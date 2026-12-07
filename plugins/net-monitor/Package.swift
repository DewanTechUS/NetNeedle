// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "NetneedleNetMonitor",
    platforms: [.iOS(.v16)],
    products: [
        .library(
            name: "NetneedleNetMonitor",
            targets: ["NetMonitorPlugin"])
    ],
    dependencies: [
        .package(name: "capacitor-ios", path: "../../node_modules/@capacitor/ios")
    ],
    targets: [
        .target(
            name: "NetMonitorPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios")
            ],
            path: "ios/Sources/NetMonitorPlugin")
    ]
)
