// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "ApianTransit",
    platforms: [.iOS(.v17), .macOS(.v13)],
    products: [.library(name: "ApianTransit", targets: ["ApianTransit"])],
    targets: [.target(name: "ApianTransit"), .testTarget(name: "ApianTransitTests", dependencies: ["ApianTransit"])]
)
