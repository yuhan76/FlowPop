import AppKit
import WebKit

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let root = URL(fileURLWithPath: CommandLine.arguments[0]).deletingLastPathComponent()
let config = WKWebViewConfiguration()
config.websiteDataStore = .nonPersistent()
for path in ["node_modules/mermaid/dist/mermaid.min.js", "diagram.js"] {
    let js = try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8)
    config.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
}
let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1280, height: 800), configuration: config)

class Renderer: NSObject, WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(navigationAction.request.url?.absoluteString == "about:blank" ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { next() }

    func next() {
        DispatchQueue.global().async {
            guard let line = readLine() else { exit(0) }
            DispatchQueue.main.async { self.draw(line) }
        }
    }

    func draw(_ line: String) {
        guard let source = try? JSONDecoder().decode(String.self, from: Data(line.utf8)) else { exit(1) }
        view.callAsyncJavaScript("return await window.renderDiagram(text)", arguments: ["text": source],
                                 in: nil, in: .page) { result in
            guard case .success(let value) = result, let size = value as? [Int], size.count == 2,
                  size[0] > 0, size[1] > 0, size[0] <= 7600, size[1] <= 7600,
                  size[0] * size[1] <= 6400000 else {
                self.finish(nil)
                return
            }
            let rect = NSRect(x: 0, y: 0, width: size[0], height: size[1])
            view.setFrameSize(rect.size)
            let snapshot = WKSnapshotConfiguration()
            snapshot.rect = rect
            let scale = NSScreen.main?.backingScaleFactor ?? 1
            snapshot.snapshotWidth = NSNumber(value: Double(size[0] * 2) / scale)
            view.takeSnapshot(with: snapshot) { image, _ in
                guard let cg = image?.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
                    self.finish(nil)
                    return
                }
                self.finish(NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:]))
            }
        }
    }

    func finish(_ png: Data?) {
        print(png?.base64EncodedString() ?? "-")
        fflush(stdout)
        next()
    }
}

let renderer = Renderer()
view.navigationDelegate = renderer
view.loadHTMLString("""
    <!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
    <style>body{margin:0;background:#10161f}main{display:inline-block;padding:14px}
    main>svg{display:block;max-width:none!important}</style><main></main>
    """, baseURL: nil)
app.run()
