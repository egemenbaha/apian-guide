import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

// Original book/check drawing, also represented by Android's ic_book.xml.
let side = 1024
let context = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0,
                        space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
context.setFillColor(CGColor(red: 0.2, green: 0.4, blue: 0.8, alpha: 1))
context.fill(CGRect(x: 0, y: 0, width: side, height: side))
context.translateBy(x: 0, y: CGFloat(side)); context.scaleBy(x: CGFloat(side) / 48, y: -CGFloat(side) / 48)
context.setStrokeColor(CGColor(gray: 1, alpha: 1)); context.setLineWidth(2.5)
context.setLineCap(.round); context.setLineJoin(.round)
context.move(to: CGPoint(x: 24, y: 36)); context.addLine(to: CGPoint(x: 24, y: 16))
context.addCurve(to: CGPoint(x: 8, y: 14), control1: CGPoint(x: 20, y: 12), control2: CGPoint(x: 15, y: 12))
context.addLine(to: CGPoint(x: 8, y: 33)); context.addCurve(to: CGPoint(x: 24, y: 36), control1: CGPoint(x: 15, y: 31), control2: CGPoint(x: 20, y: 32))
context.move(to: CGPoint(x: 24, y: 16)); context.addCurve(to: CGPoint(x: 40, y: 14), control1: CGPoint(x: 28, y: 12), control2: CGPoint(x: 33, y: 12))
context.addLine(to: CGPoint(x: 40, y: 33)); context.addCurve(to: CGPoint(x: 24, y: 36), control1: CGPoint(x: 33, y: 31), control2: CGPoint(x: 28, y: 32))
context.move(to: CGPoint(x: 29, y: 22)); context.addLine(to: CGPoint(x: 33, y: 26)); context.addLine(to: CGPoint(x: 40, y: 18)); context.strokePath()
let url = URL(fileURLWithPath: CommandLine.arguments[1])
let destination = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(destination, context.makeImage()!, nil)
precondition(CGImageDestinationFinalize(destination))
