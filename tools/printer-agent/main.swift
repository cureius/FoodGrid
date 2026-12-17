// FoodGrid print agent: keeps a Bluetooth thermal printer connected and prints ESC/POS jobs sent by the web app.
//
//   swiftc -O -o foodgrid-printer-agent main.swift -framework IOBluetooth
//   ./foodgrid-printer-agent --device 86-67-7A-78-03-11 --allow-origin http://localhost:3001
//
// Why it exists: macOS only keeps a Bluetooth printer connected while something holds the link open and
// re-opens it when the printer drops (idle sleep, range). A phone app does that; the browser can't. This
// agent does, then exposes a tiny localhost HTTP API:  GET /status   POST /print (raw ESC/POS bytes)
import Foundation
import IOBluetooth
import Network

let argv = CommandLine.arguments
func opt(_ name: String, _ def: String) -> String {
  if let i = argv.firstIndex(of: name), i + 1 < argv.count { return argv[i + 1] }
  return def
}
let deviceAddress = opt("--device", "")
let httpPort = UInt16(opt("--port", "9101")) ?? 9101
let allowedOrigins = opt("--allow-origin", "http://localhost:3001").split(separator: ",").map { String($0).trimmingCharacters(in: .whitespaces) }
let chunkSize = Int(opt("--chunk", "32")) ?? 32
let chunkDelayUs = useconds_t((Int(opt("--chunk-delay-ms", "60")) ?? 60) * 1000)

if deviceAddress.isEmpty {
  print("Usage: foodgrid-printer-agent --device AA-BB-CC-DD-EE-FF [--port 9101] [--allow-origin http://localhost:3001,https://pos.example.com]")
  print("Find the address in:  system_profiler SPBluetoothDataType | grep -A3 <printer name>")
  exit(2)
}

func log(_ s: String) {
  let f = DateFormatter(); f.dateFormat = "HH:mm:ss"
  FileHandle.standardError.write("[\(f.string(from: Date()))] \(s)\n".data(using: .utf8)!)
}

final class Link: NSObject, IOBluetoothRFCOMMChannelDelegate {
  var device: IOBluetoothDevice?
  var channel: IOBluetoothRFCOMMChannel?
  var lastError = "not connected yet"
  var wasConnected = false

  var connected: Bool { (channel?.isOpen() ?? false) }

  func rfcommChannelClosed(_ rfcommChannel: IOBluetoothRFCOMMChannel!) {
    log("link closed by printer")
    channel = nil
  }

  /// Must run on the main thread (IOBluetooth needs the main run loop).
  @discardableResult
  func connect() -> Bool {
    if connected { return true }
    channel = nil
    guard let dev = IOBluetoothDevice(addressString: deviceAddress) else { lastError = "bad device address"; return false }
    device = dev
    if !dev.isConnected() {
      let r = dev.openConnection()
      if r != kIOReturnSuccess { lastError = "can't reach the printer (is it on and in range?)"; return false }
    }
    let uuid = IOBluetoothSDPUUID(uuid16: 0x1101) // Serial Port Profile
    var record = dev.getServiceRecord(for: uuid)
    if record == nil {
      _ = dev.performSDPQuery(nil)
      RunLoop.current.run(until: Date().addingTimeInterval(3))
      record = dev.getServiceRecord(for: uuid)
    }
    var channelID: BluetoothRFCOMMChannelID = 0
    guard let rec = record, rec.getRFCOMMChannelID(&channelID) == kIOReturnSuccess else {
      lastError = "printer has no serial service"; return false
    }
    var ch: IOBluetoothRFCOMMChannel?
    let r = dev.openRFCOMMChannelSync(&ch, withChannelID: channelID, delegate: self)
    guard r == kIOReturnSuccess, let opened = ch else { lastError = "couldn't open the print channel (\(r))"; return false }
    channel = opened
    lastError = ""
    return true
  }

  func write(_ data: Data) -> String? {
    guard connect(), let ch = channel else { return lastError }
    var offset = 0
    while offset < data.count {
      let end = min(offset + chunkSize, data.count)
      var piece = [UInt8](data[offset..<end])
      let r = piece.withUnsafeMutableBytes { ch.writeSync($0.baseAddress, length: UInt16($0.count)) }
      if r != kIOReturnSuccess { channel = nil; return "write failed (\(r)); the printer dropped the link" }
      offset = end
      usleep(chunkDelayUs)
    }
    usleep(300_000)
    return nil
  }

  /// A printer status request: no paper used, just traffic so the printer doesn't idle-sleep.
  func keepAlive() { _ = write(Data([0x10, 0x04, 0x01])) }

  func tick() {
    let was = wasConnected
    if !connected { connect() }
    wasConnected = connected
    if wasConnected != was { log(wasConnected ? "printer connected" : "printer disconnected: \(lastError)") }
  }
}

let link = Link()

// ---- HTTP -----------------------------------------------------------------------------------------
func corsHeaders(_ origin: String?) -> String {
  guard let o = origin, allowedOrigins.contains(o) || allowedOrigins.contains("*") else { return "" }
  return "Access-Control-Allow-Origin: \(o)\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nAccess-Control-Allow-Private-Network: true\r\nVary: Origin\r\n"
}

func respond(_ c: NWConnection, status: String, origin: String?, body: String = "") {
  let head = "HTTP/1.1 \(status)\r\n\(corsHeaders(origin))Content-Type: application/json\r\nContent-Length: \(body.utf8.count)\r\nConnection: close\r\n\r\n"
  c.send(content: (head + body).data(using: .utf8), completion: .contentProcessed { _ in c.cancel() })
}

func json(_ d: [String: Any]) -> String {
  (try? String(data: JSONSerialization.data(withJSONObject: d), encoding: .utf8)) ?? "{}"
}

func handle(_ c: NWConnection, buffer: Data) {
  guard let split = buffer.range(of: Data("\r\n\r\n".utf8)) else { return receive(c, buffer) }
  let headText = String(data: buffer[..<split.lowerBound], encoding: .utf8) ?? ""
  let lines = headText.components(separatedBy: "\r\n")
  let parts = (lines.first ?? "").split(separator: " ")
  let method = parts.first.map(String.init) ?? "", path = parts.count > 1 ? String(parts[1]) : ""
  var headers: [String: String] = [:]
  for l in lines.dropFirst() { if let i = l.firstIndex(of: ":") { headers[l[..<i].lowercased()] = l[l.index(after: i)...].trimmingCharacters(in: .whitespaces) } }
  let origin = headers["origin"]
  let length = Int(headers["content-length"] ?? "0") ?? 0
  let body = buffer[split.upperBound...]
  if body.count < length { return receive(c, buffer) }

  if let o = origin, !(allowedOrigins.contains(o) || allowedOrigins.contains("*")) {
    return respond(c, status: "403 Forbidden", origin: nil, body: json(["error": "origin not allowed"]))
  }
  switch (method, path) {
  case ("OPTIONS", _): respond(c, status: "204 No Content", origin: origin)
  case ("GET", "/status"):
    DispatchQueue.main.async {
      respond(c, status: "200 OK", origin: origin, body: json(["connected": link.connected, "error": link.lastError, "device": deviceAddress]))
    }
  case ("POST", "/print"):
    let data = Data(body.prefix(length))
    DispatchQueue.main.async {
      if let err = link.write(data) { respond(c, status: "503 Service Unavailable", origin: origin, body: json(["error": err])) }
      else { respond(c, status: "200 OK", origin: origin, body: json(["ok": true, "bytes": data.count])) }
    }
  default: respond(c, status: "404 Not Found", origin: origin, body: json(["error": "not found"]))
  }
}

func receive(_ c: NWConnection, _ acc: Data) {
  c.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, _, done, err in
    var buf = acc
    if let d = data { buf.append(d) }
    if err != nil || (done && data == nil) { c.cancel(); return }
    if buf.count > 2_000_000 { c.cancel(); return }
    handle(c, buffer: buf)
  }
}

let params = NWParameters.tcp
params.requiredLocalEndpoint = NWEndpoint.hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: httpPort)!)
let listener = try NWListener(using: params)
listener.newConnectionHandler = { c in c.start(queue: .global()); receive(c, Data()) }
listener.start(queue: .global())

log("FoodGrid print agent on http://127.0.0.1:\(httpPort) · printer \(deviceAddress) · origins \(allowedOrigins.joined(separator: ", "))")
Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { _ in link.tick() }
var beats = 0
Timer.scheduledTimer(withTimeInterval: 20, repeats: true) { _ in if link.connected { link.keepAlive() } ; beats += 1 }
DispatchQueue.main.async { link.tick() }
RunLoop.main.run()
