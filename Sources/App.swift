import UIKit
import WebKit
import UniformTypeIdentifiers
import GoogleMobileAds
import UserMessagingPlatform

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let c = UISceneConfiguration(name: "Default", sessionRole: session.role)
        c.delegateClass = SceneDelegate.self
        return c
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    let web = WebController()
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let ws = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: ws)
        w.rootViewController = web
        w.makeKeyAndVisible()
        window = w
        for c in options.urlContexts { web.openIncoming(c.url) }
    }
    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        for c in URLContexts { web.openIncoming(c.url) }
    }
}

// 앱 안 파일(www)을 jeil://localhost/ 주소로 내어 줍니다. (ES 모듈·워커·IndexedDB 가 정상 동작)
final class LocalScheme: NSObject, WKURLSchemeHandler {
    let root = Bundle.main.resourceURL!.appendingPathComponent("www", isDirectory: true).standardizedFileURL
    static let types: [String: String] = [
        "html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "mjs": "text/javascript; charset=utf-8",
        "css": "text/css; charset=utf-8", "json": "application/json", "webmanifest": "application/manifest+json",
        "wasm": "application/wasm", "svg": "image/svg+xml", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg",
        "ttf": "font/ttf", "otf": "font/otf", "woff2": "font/woff2", "txt": "text/plain; charset=utf-8", "md": "text/plain; charset=utf-8"]
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.path), let data = try? Data(contentsOf: file) else {
            task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: [:])!)
            task.didFinish(); return
        }
        let type = LocalScheme.types[file.pathExtension.lowercased()] ?? "application/octet-stream"
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": type, "Content-Length": String(data.count), "Cache-Control": "no-cache"])!)
        task.didReceive(data)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

final class WebController: UIViewController, WKScriptMessageHandler, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate, UIDocumentPickerDelegate {
    var web: WKWebView!
    var ready = false
    var pending: [URL] = []          // 앱이 준비되기 전에 들어온 파일
    var queue: [(String, String, Data)] = []  // 보낼 파일(이름, 형식, 내용)
    var sending = false
    var exportURL: URL?
    let admob = AdMob()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let cfg = WKWebViewConfiguration()
        cfg.setURLSchemeHandler(LocalScheme(), forURLScheme: "jeil")
        cfg.allowsInlineMediaPlayback = true
        cfg.websiteDataStore = .default()
        let uc = cfg.userContentController
        uc.add(self, name: "jeil")
        uc.addScriptMessageHandler(self, contentWorld: .page, name: "jeilAsync")
        let shim = """
        (function(){
          const post = m => window.webkit.messageHandlers.jeil.postMessage(m);
          const ask = m => window.webkit.messageHandlers.jeilAsync.postMessage(m);
          window.JeilNative = {
            ready(){ post({t:'ready'}); },
            saveFile(name, type, b64){ post({t:'save', name, type, b64}); },
            shareFile(name, type, b64){ post({t:'share', name, type, b64}); },
            printDocument(name){ post({t:'print', name: String(name||'')}); },
            openFiles(){ post({t:'open'}); },
            setLang(code){ post({t:'lang', code: String(code||'')}); },
            nextFile(){ post({t:'next'}); },
            closeApp(){}
          };
          window.__jeilErrors = [];
          addEventListener('error', e => window.__jeilErrors.push('E ' + (e.message||'') + ' @' + (e.filename||'') + ':' + (e.lineno||'')));
          addEventListener('unhandledrejection', e => window.__jeilErrors.push('R ' + String(e.reason && (e.reason.stack || e.reason.message) || e.reason)));
          const ce = console.error.bind(console), cw = console.warn.bind(console);
          console.error = (...a) => { window.__jeilErrors.push('C ' + a.map(String).join(' ')); ce(...a); };
          console.warn = (...a) => { window.__jeilErrors.push('W ' + a.map(String).join(' ')); cw(...a); };
        })();
        """
        uc.addUserScript(WKUserScript(source: shim, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: .zero, configuration: cfg)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.translatesAutoresizingMaskIntoConstraints = false
        web.isOpaque = false
        web.backgroundColor = .systemBackground
        view.addSubview(web)
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
            web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            web.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor)])
        web.load(URLRequest(url: URL(string: "jeil://localhost/index.html")!))
    }

    // MARK: 파일 받기
    func openIncoming(_ url: URL) {
        if !ready || web == nil { pending.append(url); return }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else { return }
        let type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        queue.append((url.lastPathComponent, type, data))
        pump()
    }
    func pump() {
        guard ready, !sending, !queue.isEmpty else { return }
        sending = true
        let (name, type, data) = queue.removeFirst()
        let b64 = data.base64EncodedString()
        var js = "window.jeilStartFile();"
        let step = 512 * 1024
        var i = b64.startIndex
        while i < b64.endIndex {
            let j = b64.index(i, offsetBy: step, limitedBy: b64.endIndex) ?? b64.endIndex
            js += "window.jeilAppendFile('\(b64[i..<j])');"
            i = j
        }
        js += "window.jeilFinishFile(\(jsString(name)), \(jsString(type)));"
        web.evaluateJavaScript(js) { _, err in if err != nil { self.sending = false; self.pump() } }
    }
    func jsString(_ s: String) -> String {
        let d = try! JSONSerialization.data(withJSONObject: [s]); let a = String(data: d, encoding: .utf8)!
        return String(a.dropFirst().dropLast())
    }

    // MARK: 웹 → 앱
    func userContentController(_ uc: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let m = message.body as? [String: Any] else { return }
        handle(m)
    }
    func handle(_ m: [String: Any]) {
        guard let t = m["t"] as? String else { return }
        switch t {
        case "ready":
            ready = true
            let p = pending; pending = []; p.forEach(openIncoming)
            if let path = UserDefaults.standard.string(forKey: "jeilTest") { openIncoming(URL(fileURLWithPath: path)) }
            if let list = UserDefaults.standard.string(forKey: "jeilDemo") { runDemo(list.split(separator: "|").map(String.init)) }
            if let out = UserDefaults.standard.string(forKey: "jeilProbe") {
                DispatchQueue.main.asyncAfter(deadline: .now() + 40) {
                    self.web.evaluateJavaScript("JSON.stringify({errors: window.__jeilErrors, text: document.body.innerText.slice(0, 1500), wasm: typeof WebAssembly})") { r, e in
                        let ads = AdMob.events.joined(separator: "\n")
                        try? (((r as? String) ?? String(describing: e)) + "\n---ads---\n" + ads).write(toFile: out, atomically: true, encoding: .utf8)
                    }
                }
            }
            if !UserDefaults.standard.bool(forKey: "jeilNoAds") { admob.start(from: self) }
        case "next":
            sending = false; pump()
        case "open":
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.item], asCopy: true)
            picker.allowsMultipleSelection = true
            picker.delegate = self
            present(picker, animated: true)
        case "save", "share":
            guard let name = m["name"] as? String, let b64 = m["b64"] as? String, let data = Data(base64Encoded: b64) else { return }
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let safe = name.replacingOccurrences(of: "/", with: "_")
            let file = dir.appendingPathComponent(safe.isEmpty ? "document" : safe)
            do { try data.write(to: file) } catch { return }
            if t == "save" {
                exportURL = file
                let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
                picker.delegate = self
                present(picker, animated: true)
            } else {
                let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
                share.popoverPresentationController?.sourceView = view
                share.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
                present(share, animated: true)
            }
        case "print":
            let pc = UIPrintInteractionController.shared
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .general
            info.jobName = (m["name"] as? String) ?? "JEIL Office"
            pc.printInfo = info
            pc.printFormatter = web.viewPrintFormatter()
            pc.present(animated: true)
        case "openUrl":
            if let s = m["url"] as? String, let u = URL(string: s), u.scheme == "https" { UIApplication.shared.open(u) }
        default: break
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        if controller.documentPickerMode == .exportToService || exportURL != nil && urls.first?.lastPathComponent == exportURL?.lastPathComponent {
            let name = urls.first?.lastPathComponent ?? ""
            exportURL = nil
            web.evaluateJavaScript("window.jeilNativeSaved && window.jeilNativeSaved(\(jsString("✓ " + name)))")
            return
        }
        urls.forEach(openIncoming)
    }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { exportURL = nil }

    // MARK: 데모(심사용 화면 녹화: 실행 인자 -jeilDemo "파일1|파일2|...")
    func runDemo(_ paths: [String]) {
        var t = 4.0
        for p in paths {
            DispatchQueue.main.asyncAfter(deadline: .now() + t) { self.openIncoming(URL(fileURLWithPath: p)) }
            DispatchQueue.main.asyncAfter(deadline: .now() + t + 7) {
                self.web.evaluateJavaScript("(()=>{const e=[...document.querySelectorAll('*')].find(x=>x.scrollHeight>x.clientHeight+200&&getComputedStyle(x).overflowY!='visible');if(e)e.scrollBy({top:420,behavior:'smooth'})})()")
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + t + 13) {
                self.web.evaluateJavaScript("document.querySelector('[data-action=\"home\"]')?.click()")
            }
            t += 16
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + t) { self.handle(["t": "open"]) }
        DispatchQueue.main.asyncAfter(deadline: .now() + t + 5) { self.presentedViewController?.dismiss(animated: true) }
    }

    func userContentController(_ uc: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        replyHandler(nil, nil)
    }

    // MARK: 주소 이동
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = action.request.url else { decisionHandler(.cancel); return }
        if u.scheme == "jeil" || u.scheme == "about" || u.scheme == "blob" || u.scheme == "data" { decisionHandler(.allow); return }
        if u.scheme == "https" || u.scheme == "http" || u.scheme == "mailto" || u.scheme == "tel" { UIApplication.shared.open(u) }
        decisionHandler(.cancel)
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = action.request.url, u.scheme == "https" || u.scheme == "http" { UIApplication.shared.open(u) }
        return nil
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { ready = false; webView.reload() }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(a, animated: true)
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: NSLocalizedString("Cancel", comment: ""), style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(a, animated: true)
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: NSLocalizedString("Cancel", comment: ""), style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
        present(a, animated: true)
    }
}

// 애드몹 전면 광고 (안드로이드 앱과 같은 방식): 동의(UMP) → 시작할 때 1번 → 사용 중 30분마다 1번.
// 발표 중·다른 화면(파일 선택·공유)이 떠 있을 때는 미룹니다. 불러오기 실패 시 30초부터 최대 10분까지 늘려 가며 다시 시도.
final class AdMob: NSObject, FullScreenContentDelegate {
    static var events: [String] = []
    static func log(_ m: String) { NSLog("JeilAds \(m)"); events.append("\(Int(Date().timeIntervalSince1970) % 1000) \(m)") }
    static let unitID = "ca-app-pub-1508731247740154/4852885625"
    static let interval: TimeInterval = 30 * 60
    weak var host: WebController?
    var ad: InterstitialAd?
    var loadedAt = Date.distantPast
    var lastShown = Date.distantPast
    var loading = false, started = false, showing = false, wantStart = true
    var retry: TimeInterval = 30
    var timer: Timer?

    func start(from vc: WebController) {
        guard !started else { return }
        started = true; host = vc
        let params = RequestParameters()
        AdMob.log("consent request")
        ConsentInformation.shared.requestConsentInfoUpdate(with: params) { [weak self] err in
            AdMob.log("consent info: \(err?.localizedDescription ?? "ok") status=\(ConsentInformation.shared.consentStatus.rawValue) can=\(ConsentInformation.shared.canRequestAds)")
            DispatchQueue.main.async {
                guard let self, let vc = self.host else { return }
                ConsentForm.loadAndPresentIfRequired(from: vc) { [weak self] err in
                    AdMob.log("form: \(err?.localizedDescription ?? "ok")")
                    DispatchQueue.main.async { self?.begin() }
                }
            }
        }
        // 동의 정보를 못 받아도(인터넷 없음 등) 이전 동의가 있으면 광고 가능
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in self?.begin() }
    }
    private var begun = false
    func begin() {
        AdMob.log("begin can=\(ConsentInformation.shared.canRequestAds) begun=\(begun)")
        guard !begun, ConsentInformation.shared.canRequestAds else { return }
        begun = true; lastShown = Date()   // 시작 광고를 못 띄우면 30분 뒤 첫 광고
        MobileAds.shared.start { [weak self] _ in DispatchQueue.main.async { self?.load() } }
        timer = Timer.scheduledTimer(withTimeInterval: 20, repeats: true) { [weak self] _ in self?.tick() }
    }
    func load() {
        guard !loading, ad == nil else { return }
        loading = true
        AdMob.log("load")
        InterstitialAd.load(with: AdMob.unitID, request: Request()) { [weak self] ad, err in
            DispatchQueue.main.async {
                guard let self else { return }
                self.loading = false
                if let ad {
                    AdMob.log("loaded")
                    self.ad = ad; ad.fullScreenContentDelegate = self
                    self.loadedAt = Date(); self.retry = 30
                    if self.wantStart && Date().timeIntervalSince(self.lastShown) < 90 { self.tryShow() } else { self.wantStart = false }
                } else {
                    AdMob.log("load failed: \(err?.localizedDescription ?? "")")
                    let wait = self.retry; self.retry = min(self.retry * 2, 600)
                    DispatchQueue.main.asyncAfter(deadline: .now() + wait) { self.load() }
                }
            }
        }
    }
    func tick() {
        if let _ = ad, Date().timeIntervalSince(loadedAt) > 55 * 60 { ad = nil; load(); return }
        if ad == nil { load(); return }
        if Date().timeIntervalSince(lastShown) >= AdMob.interval { tryShow() }
    }
    func tryShow() {
        guard let vc = host, let ad, !showing, UIApplication.shared.applicationState == .active,
              vc.presentedViewController == nil, vc.view.window != nil else { return }
        vc.web.evaluateJavaScript("document.body.classList.contains('presentation')||document.body.classList.contains('presenter')||!!document.getElementById('pdfShow')") { [weak self] r, _ in
            guard let self, (r as? Bool) != true, self.ad === ad, vc.presentedViewController == nil else { return }
            AdMob.log("present")
            self.showing = true; self.wantStart = false; self.lastShown = Date()
            ad.present(from: vc)
        }
    }
    func adDidDismissFullScreenContent(_ ad: FullScreenPresentingAd) {
        showing = false; self.ad = nil; lastShown = Date(); load()
    }
    func ad(_ ad: FullScreenPresentingAd, didFailToPresentFullScreenContentWithError error: Error) {
        showing = false; self.ad = nil; load()
    }
}
