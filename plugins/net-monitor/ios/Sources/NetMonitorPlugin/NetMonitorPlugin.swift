import Foundation
import Capacitor
import Darwin

/// Live, device-wide network counters for the NetNeedle monitor screen.
/// iOS doesn't allow apps to draw in the status bar, so the status-bar meter is Android-only.
@objc(NetMonitorPlugin)
public class NetMonitorPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NetMonitorPlugin"
    public let jsName = "NetMonitor"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getCounters", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startStatusBarMeter", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopStatusBarMeter", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getStatusBarMeter", returnType: CAPPluginReturnPromise)
    ]

    @objc func getCounters(_ call: CAPPluginCall) {
        guard let c = NetCounters.read() else {
            call.reject("Couldn't read network statistics.", "UNSUPPORTED")
            return
        }
        call.resolve([
            "rx": c.wifiRx + c.cellRx,
            "tx": c.wifiTx + c.cellTx,
            "mobileRx": c.cellRx,
            "mobileTx": c.cellTx,
            "t": ProcessInfo.processInfo.systemUptime * 1000
        ])
    }

    @objc func startStatusBarMeter(_ call: CAPPluginCall) {
        call.unavailable("The status-bar meter is only available on Android.")
    }

    @objc func stopStatusBarMeter(_ call: CAPPluginCall) {
        call.resolve(["enabled": false, "supported": false])
    }

    @objc func getStatusBarMeter(_ call: CAPPluginCall) {
        call.resolve(["enabled": false, "supported": false])
    }
}

/// Sums the byte counters of the Wi-Fi/Ethernet (`en*`) and cellular (`pdp_ip*`) interfaces.
/// The kernel keeps these as 32-bit values that wrap at 4 GB; the app ignores the one reading where that happens.
struct NetCounters {
    var wifiRx: UInt64 = 0, wifiTx: UInt64 = 0, cellRx: UInt64 = 0, cellTx: UInt64 = 0

    static func read() -> NetCounters? {
        var head: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&head) == 0, let first = head else { return nil }
        defer { freeifaddrs(head) }

        var out = NetCounters()
        var cursor: UnsafeMutablePointer<ifaddrs>? = first
        while let ifa = cursor?.pointee {
            defer { cursor = ifa.ifa_next }
            guard let addr = ifa.ifa_addr, addr.pointee.sa_family == UInt8(AF_LINK),
                  let raw = ifa.ifa_data else { continue }
            let data = raw.assumingMemoryBound(to: if_data.self).pointee
            let name = String(cString: ifa.ifa_name)
            if name.hasPrefix("en") {
                out.wifiRx += UInt64(data.ifi_ibytes)
                out.wifiTx += UInt64(data.ifi_obytes)
            } else if name.hasPrefix("pdp_ip") {
                out.cellRx += UInt64(data.ifi_ibytes)
                out.cellTx += UInt64(data.ifi_obytes)
            }
        }
        return out
    }
}
