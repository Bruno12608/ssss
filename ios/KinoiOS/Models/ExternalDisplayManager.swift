import Combine
import SwiftUI
import UIKit
import WebKit

/// Hosts the active WKWebView edge-to-edge in native full-resolution 16:9 landscape on an
/// external AirPlay / HDMI display while the iPhone stays locked upright as a D-pad remote.
@MainActor
final class ExternalDisplayManager: ObservableObject {
    static let shared = ExternalDisplayManager()

    @Published private(set) var isExternalConnected: Bool = false
    @Published private(set) var externalResolutionLabel: String = ""
    /// When false, the separate external UIWindow is torn down so standard AirPlay Screen Mirroring works normally.
    @Published var tvModeEnabled: Bool = true {
        didSet {
            if tvModeEnabled {
                checkExistingExternalScenes()
            } else {
                detachExternalWindow(keepMirroring: true)
            }
        }
    }

    private(set) var externalWindow: UIWindow?
    private weak var mainWebView: WKWebView?
    private weak var overlayWebView: WKWebView?
    private weak var mainHostContainer: UIView?
    private weak var overlayHostContainer: UIView?
    private var showingOverlay: Bool = false
    private var cancellables: Set<AnyCancellable> = []

    weak var browserState: TvBrowserState?

    private init() {
        NotificationCenter.default.publisher(for: UIScene.didActivateNotification)
            .receive(on: RunLoop.main)
            .sink { [weak self] note in
                guard let self, self.tvModeEnabled,
                      let scene = note.object as? UIWindowScene else { return }
                if self.isExternalScene(scene) {
                    self.attachExternalScene(scene)
                }
            }
            .store(in: &cancellables)

        NotificationCenter.default.publisher(for: UIScene.willConnectNotification)
            .receive(on: RunLoop.main)
            .sink { [weak self] note in
                guard let self, self.tvModeEnabled,
                      let scene = note.object as? UIWindowScene else { return }
                if self.isExternalScene(scene) {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) {
                        self.attachExternalScene(scene)
                    }
                }
            }
            .store(in: &cancellables)

        NotificationCenter.default.publisher(for: UIScene.didDisconnectNotification)
            .receive(on: RunLoop.main)
            .sink { [weak self] note in
                guard let scene = note.object as? UIWindowScene else { return }
                if self?.externalWindow?.windowScene == scene {
                    self?.detachExternalWindow(keepMirroring: false)
                }
            }
            .store(in: &cancellables)

        NotificationCenter.default.publisher(for: UIScreen.didConnectNotification)
            .receive(on: RunLoop.main)
            .sink { [weak self] _ in
                guard let self, self.tvModeEnabled else { return }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                    self.checkExistingExternalScenes()
                }
            }
            .store(in: &cancellables)

        NotificationCenter.default.publisher(for: UIScreen.didDisconnectNotification)
            .receive(on: RunLoop.main)
            .sink { [weak self] _ in
                self?.detachExternalWindow(keepMirroring: false)
            }
            .store(in: &cancellables)
    }

    func bind(state: TvBrowserState) {
        self.browserState = state
        showingOverlay = state.isOverlayOpen
        state.$isOverlayOpen
            .receive(on: RunLoop.main)
            .sink { [weak self] isOpen in
                self?.showingOverlay = isOpen
                self?.routeActiveWebView()
            }
            .store(in: &cancellables)
        if tvModeEnabled {
            checkExistingExternalScenes()
        }
    }

    func registerMainWebView(_ webView: WKWebView, in host: UIView) {
        mainWebView = webView
        mainHostContainer = host
        routeActiveWebView()
    }

    func registerOverlayWebView(_ webView: WKWebView, in host: UIView) {
        overlayWebView = webView
        overlayHostContainer = host
        routeActiveWebView()
    }

    func unregisterOverlayWebView(_ webView: WKWebView) {
        if overlayWebView === webView {
            overlayWebView = nil
            overlayHostContainer = nil
            routeActiveWebView()
        }
    }

    /// Dispatches Apple TV-style spatial navigation commands to the active TV WKWebView.
    func sendRemoteCommand(_ command: String) {
        let activeWebView = (showingOverlay ? overlayWebView : mainWebView) ?? mainWebView
        guard let webView = activeWebView else { return }

        let escaped = command.replacingOccurrences(of: "'", with: "")
        if showingOverlay {
            let js: String
            switch escaped {
            case "playPause":
                js = "(function(){var v=document.querySelector('video');if(!v)return;if(v.paused){v.play().catch(function(){});}else{v.pause();}})();"
            case "up":
                js = "window.scrollBy({top:-260,behavior:'smooth'});"
            case "down":
                js = "window.scrollBy({top:260,behavior:'smooth'});"
            case "left":
                js = "window.scrollBy({left:-260,behavior:'smooth'});"
            case "right":
                js = "window.scrollBy({left:260,behavior:'smooth'});"
            default:
                js = ""
            }
            if !js.isEmpty {
                webView.evaluateJavaScript(js, completionHandler: nil)
            }
            return
        }

        let js = "window.__kinoRemoteCommand && window.__kinoRemoteCommand('\(escaped)');"
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    private func isExternalScene(_ scene: UIWindowScene) -> Bool {
        if #available(iOS 16.0, *) {
            return scene.session.role == .windowExternalDisplayNonInteractive
        }
        return scene.session.role == .windowExternalDisplay
    }

    private func hasAnyExternalScreen() -> Bool {
        if UIApplication.shared.connectedScenes.contains(where: {
            ($0 as? UIWindowScene).map(isExternalScene) == true
        }) {
            return true
        }
        return UIScreen.screens.count > 1
    }

    private func preferredResolutionLabel(fallback: String) -> String {
        for scene in UIApplication.shared.connectedScenes {
            if let windowScene = scene as? UIWindowScene, isExternalScene(windowScene) {
                return configureHighestQuality(for: windowScene.screen)
            }
        }
        if UIScreen.screens.count > 1, let externalScreen = UIScreen.screens.first(where: { $0 !== UIScreen.main }) {
            return configureHighestQuality(for: externalScreen)
        }
        return fallback
    }

    /// Selects the highest available resolution mode and disables overscan insets so AirPlay
    /// renders sharp edge-to-edge pixels instead of a blurred, scaled viewport.
    private func configureHighestQuality(for screen: UIScreen) -> String {
        screen.overscanCompensation = .none
        let bestMode = screen.availableModes.max { a, b in
            (a.size.width * a.size.height) < (b.size.width * b.size.height)
        }
        if let bestMode {
            screen.currentMode = bestMode
            let w = Int(bestMode.size.width.rounded())
            let h = Int(bestMode.size.height.rounded())
            return "\(w)×\(h)"
        }
        let native = screen.nativeBounds.size
        if native.width > 0 && native.height > 0 {
            return "\(Int(native.width.rounded()))×\(Int(native.height.rounded()))"
        }
        let b = screen.bounds.size
        return "\(Int((b.width * screen.scale).rounded()))×\(Int((b.height * screen.scale).rounded()))"
    }

    private func checkExistingExternalScenes() {
        guard tvModeEnabled else { return }
        for scene in UIApplication.shared.connectedScenes {
            guard let windowScene = scene as? UIWindowScene,
                  isExternalScene(windowScene) else { continue }
            attachExternalScene(windowScene)
            return
        }
    }

    private func attachExternalScene(_ scene: UIWindowScene) {
        guard tvModeEnabled else { return }
        // Wait until we actually have a WKWebView to avoid flashing a blank black screen.
        guard mainWebView != nil || overlayWebView != nil else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self, weak scene] in
                guard let self, let scene, self.tvModeEnabled else { return }
                self.attachExternalScene(scene)
            }
            return
        }

        let resolutionLabel = configureHighestQuality(for: scene.screen)

        if externalWindow?.windowScene == scene {
            externalWindow?.frame = scene.coordinateSpace.bounds
            externalWindow?.contentScaleFactor = scene.screen.scale
            externalResolutionLabel = resolutionLabel
            browserState?.setExternalDisplayConnected(true, resolution: resolutionLabel)
            routeActiveWebView()
            return
        }

        let bounds = scene.coordinateSpace.bounds.width > 0
            ? scene.coordinateSpace.bounds
            : scene.screen.bounds

        let window = UIWindow(windowScene: scene)
        window.frame = bounds
        window.contentScaleFactor = scene.screen.scale
        window.backgroundColor = UIColor(red: 4 / 255, green: 5 / 255, blue: 8 / 255, alpha: 1)

        let rootVC = ExternalTvViewController()
        rootVC.view.frame = window.bounds
        rootVC.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        rootVC.view.backgroundColor = UIColor(red: 4 / 255, green: 5 / 255, blue: 8 / 255, alpha: 1)
        rootVC.onRemoteCommand = { [weak self] cmd in
            Task { @MainActor in
                self?.sendRemoteCommand(cmd)
            }
        }

        window.rootViewController = rootVC
        window.isHidden = false
        window.layoutIfNeeded()

        externalWindow = window
        externalResolutionLabel = resolutionLabel
        isExternalConnected = true
        browserState?.setExternalDisplayConnected(true, resolution: resolutionLabel)
        routeActiveWebView()

        // Force a second layout + WebKit repaint once the external AirPlay screen settles.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in
            self?.forceExternalRepaint()
        }
    }

    private func detachExternalWindow(keepMirroring: Bool) {
        let previousResolution = externalResolutionLabel

        // Move both WebViews safely back to their iPhone host containers before hiding the TV window.
        place(mainWebView, inside: mainHostContainer, isExternal: false, isMainApp: true)
        place(overlayWebView, inside: overlayHostContainer, isExternal: false, isMainApp: false)

        externalWindow?.isHidden = true
        externalWindow?.rootViewController = nil
        externalWindow = nil

        if keepMirroring {
            externalResolutionLabel = ""
            isExternalConnected = false
            browserState?.setExternalDisplayConnected(false, resolution: nil)
        } else {
            let stillConnected = hasAnyExternalScreen()
            let nextResolution = stillConnected ? preferredResolutionLabel(fallback: previousResolution) : ""
            externalResolutionLabel = nextResolution
            isExternalConnected = stillConnected
            browserState?.setExternalDisplayConnected(
                stillConnected,
                resolution: stillConnected && !nextResolution.isEmpty ? nextResolution : nil
            )
        }
    }

    private func place(_ webView: WKWebView?, inside container: UIView?, isExternal: Bool, isMainApp: Bool) {
        guard let webView, let container else { return }

        let targetScale = isExternal
            ? (externalWindow?.windowScene?.screen.scale ?? UIScreen.main.scale)
            : UIScreen.main.scale
        webView.contentScaleFactor = targetScale
        webView.scrollView.contentScaleFactor = targetScale

        if isMainApp {
            // Switch the main Kino web app to full desktop/TV mode on the external screen so
            // it renders crisp widescreen 16:9 instead of a blown-up narrow iPhone layout.
            // Also enforced per-navigation via WKWebpagePreferences in BridgeWebView.
            webView.configuration.defaultWebpagePreferences.preferredContentMode = isExternal ? .desktop : .mobile
            webView.customUserAgent = isExternal ? TvBrowserState.desktopUserAgent : TvBrowserState.mobileUserAgent
        }

        if webView.superview !== container {
            webView.removeFromSuperview()
            // Frame + autoresizingMask is far more reliable than Auto Layout when reparenting WKWebView across UIWindowScenes.
            webView.translatesAutoresizingMaskIntoConstraints = true
            webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            webView.frame = container.bounds
            container.addSubview(webView)
        } else if webView.frame != container.bounds {
            webView.frame = container.bounds
        }

        // Reset any hidden/zero alpha inherited from SwiftUI container transitions.
        webView.isHidden = false
        webView.alpha = 1
        webView.superview?.isHidden = false
        webView.superview?.alpha = 1
        webView.setNeedsLayout()
        webView.layoutIfNeeded()
        webView.setNeedsDisplay()

        let w = Int(container.bounds.width.rounded())
        let h = Int(container.bounds.height.rounded())
        if isExternal {
            webView.evaluateJavaScript(
                """
                window.__KINO_EXTERNAL_TV__ = true;
                document.documentElement.setAttribute('data-display', 'tv');
                document.documentElement.removeAttribute('data-device');
                window.dispatchEvent(new CustomEvent('kino-external-display', { detail: { connected: true, width: \(w), height: \(h), scale: \(targetScale) } }));
                window.dispatchEvent(new Event('resize'));
                requestAnimationFrame(function(){ window.scrollBy(0, 1); window.scrollBy(0, -1); });
                """,
                completionHandler: nil
            )
        } else {
            webView.evaluateJavaScript(
                """
                window.__KINO_EXTERNAL_TV__ = false;
                document.documentElement.removeAttribute('data-display');
                window.dispatchEvent(new CustomEvent('kino-external-display', { detail: { connected: false } }));
                window.dispatchEvent(new Event('resize'));
                """,
                completionHandler: nil
            )
        }
    }

    private func forceExternalRepaint() {
        guard let window = externalWindow, let tvRoot = window.rootViewController?.view else { return }
        if let scene = window.windowScene {
            externalResolutionLabel = configureHighestQuality(for: scene.screen)
            let bounds = scene.coordinateSpace.bounds.width > 0
                ? scene.coordinateSpace.bounds
                : scene.screen.bounds
            if window.frame != bounds {
                window.frame = bounds
            }
            window.contentScaleFactor = scene.screen.scale
        }
        tvRoot.frame = window.bounds
        tvRoot.setNeedsLayout()
        tvRoot.layoutIfNeeded()
        routeActiveWebView()
    }

    private func routeActiveWebView() {
        guard let tvRoot = externalWindow?.rootViewController?.view else {
            // No AirPlay TV window active — keep both WebViews on the iPhone.
            place(mainWebView, inside: mainHostContainer, isExternal: false, isMainApp: true)
            place(overlayWebView, inside: overlayHostContainer, isExternal: false, isMainApp: false)
            return
        }

        // Move the active view horizontally onto the 16:9 TV / MacBook without reloading.
        if showingOverlay, let overlay = overlayWebView {
            place(mainWebView, inside: mainHostContainer, isExternal: false, isMainApp: true)
            place(overlay, inside: tvRoot, isExternal: true, isMainApp: false)
        } else {
            place(overlayWebView, inside: overlayHostContainer, isExternal: false, isMainApp: false)
            place(mainWebView, inside: tvRoot, isExternal: true, isMainApp: true)
        }
    }
}

/// Minimal edge-to-edge landscape TV viewport controller that also forwards hardware
/// remote / keyboard D-pad presses into the active Kino WebView.
private final class ExternalTvViewController: UIViewController {
    private let spinner = UIActivityIndicatorView(style: .large)
    private let statusLabel = UILabel()
    var onRemoteCommand: ((String) -> Void)?

    override var prefersStatusBarHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }
    override var canBecomeFirstResponder: Bool { true }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 4 / 255, green: 5 / 255, blue: 8 / 255, alpha: 1)

        spinner.color = .white
        spinner.translatesAutoresizingMaskIntoConstraints = false
        spinner.startAnimating()

        statusLabel.text = "Connecting Kino in HD…"
        statusLabel.textColor = UIColor.white.withAlphaComponent(0.72)
        statusLabel.font = .systemFont(ofSize: 17, weight: .medium)
        statusLabel.translatesAutoresizingMaskIntoConstraints = false

        view.addSubview(spinner)
        view.addSubview(statusLabel)

        NSLayoutConstraint.activate([
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: view.centerYAnchor, constant: -14),
            statusLabel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            statusLabel.topAnchor.constraint(equalTo: spinner.bottomAnchor, constant: 14),
        ])
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        var handled = false
        for press in presses {
            switch press.type {
            case .upArrow:
                onRemoteCommand?("up")
                handled = true
            case .downArrow:
                onRemoteCommand?("down")
                handled = true
            case .leftArrow:
                onRemoteCommand?("left")
                handled = true
            case .rightArrow:
                onRemoteCommand?("right")
                handled = true
            case .select:
                onRemoteCommand?("select")
                handled = true
            case .menu:
                onRemoteCommand?("back")
                handled = true
            case .playPause:
                onRemoteCommand?("playPause")
                handled = true
            default:
                break
            }
        }
        if !handled {
            super.pressesBegan(presses, with: event)
        }
    }
}

/// Wrapper container UIView so SwiftUI always owns a stable host view while the
/// WKWebView can be seamlessly reparented to an AirPlay TV display and back.
final class WebViewHostContainer: UIView {
    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = UIColor(red: 5 / 255, green: 6 / 255, blue: 9 / 255, alpha: 1)
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        backgroundColor = UIColor(red: 5 / 255, green: 6 / 255, blue: 9 / 255, alpha: 1)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        for subview in subviews where subview is WKWebView {
            if subview.frame != bounds {
                subview.frame = bounds
            }
        }
    }
}
