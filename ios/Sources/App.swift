// DEVHAI for iPhone and iPad: the game runs offline from inside the app bundle
import AVFoundation
import UIKit
import WebKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        try? AVAudioSession.sharedInstance().setCategory(.playback, options: [.mixWithOthers])
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = GameController()
        window.makeKeyAndVisible()
        self.window = window
        application.isIdleTimerDisabled = true
        return true
    }
}

final class GameController: UIViewController, WKNavigationDelegate {
    private var web: WKWebView!
    private var restarts = 0

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }

    override func viewDidLoad() {
        super.viewDidLoad()
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleFiles(), forURLScheme: "devhai")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        web = WKWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.navigationDelegate = self
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 0.04, green: 0.04, blue: 0.05, alpha: 1)
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        view.backgroundColor = web.backgroundColor
        view.addSubview(web)
        load("")
    }

    private func load(_ query: String) {
        web.load(URLRequest(url: URL(string: "devhai://game/index.html" + query)!))
    }

    // iOS stops the page when memory runs out: come back at the lightest graphics level
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        restarts += 1
        if restarts <= 3 { load("?q=low") }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if url.scheme == "devhai" { return .allow }
        if url.scheme == "https" { await UIApplication.shared.open(url) }
        return .cancel
    }
}

final class BundleFiles: NSObject, WKURLSchemeHandler {
    private let root = Bundle.main.bundleURL.appendingPathComponent("web", isDirectory: true).standardizedFileURL
    private let types = ["html": "text/html; charset=utf-8", "js": "text/javascript", "json": "application/json", "jpg": "image/jpeg", "png": "image/png", "glb": "model/gltf-binary", "txt": "text/plain", "md": "text/plain"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let file = root.appendingPathComponent(url.path).standardizedFileURL
        let data = file.path.hasPrefix(root.path + "/") ? try? Data(contentsOf: file) : nil
        let headers = ["Content-Type": types[file.pathExtension] ?? "application/octet-stream", "Content-Length": String(data?.count ?? 0), "Cache-Control": "no-cache"]
        let response = HTTPURLResponse(url: url, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        task.didReceive(response)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
