import AppKit
import UserNotifications

struct Request: Decodable {
  let ask: Bool?
  let tag: String?
  let title: String?
  let body: String?
  let open: String?
}

final class Helper: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
  let center = UNUserNotificationCenter.current()

  func applicationDidFinishLaunching(_ note: Notification) {
    // Opened by a click, there is nothing on standard input: the click comes to the delegate below.
    let input = isatty(0) == 0 ? FileHandle.standardInput.readDataToEndOfFile() : Data()
    guard !input.isEmpty, let request = try? JSONDecoder().decode(Request.self, from: input) else {
      DispatchQueue.main.asyncAfter(deadline: .now() + 10) { exit(0) }
      return
    }
    center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
      guard granted else { return self.quit(1) }
      guard request.ask != true, let title = request.title else { return self.quit(0) }
      let content = UNMutableNotificationContent()
      content.title = title
      content.body = request.body ?? ""
      content.sound = .default
      if let open = request.open { content.userInfo = ["open": open] }
      let posted = UNNotificationRequest(identifier: request.tag ?? UUID().uuidString, content: content, trigger: nil)
      self.center.add(posted) { error in self.quit(error == nil ? 0 : 1) }
    }
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
    if let open = response.notification.request.content.userInfo["open"] as? String,
       let url = URL(string: open), url.scheme == "http", url.host == "127.0.0.1" {
      NSWorkspace.shared.open(url)
    }
    done()
    quit(0)
  }

  func quit(_ code: Int32) {
    DispatchQueue.main.async { exit(code) }
  }
}

let helper = Helper()
// Set before launching ends, so a click that opened the app reaches it.
UNUserNotificationCenter.current().delegate = helper
let app = NSApplication.shared
app.delegate = helper
app.run()
