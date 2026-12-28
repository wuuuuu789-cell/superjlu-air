// 由 packages/design/scripts/gen.mjs 从 tokens.json 生成，勿手改。
// SwiftUI 动态颜色（浅/深自动切换）、字阶、间距、圆角、动效常量。Widget 与 App 共用。
import SwiftUI
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

public struct SJRGBA: Sendable, Equatable {
    public let red: Double, green: Double, blue: Double, alpha: Double
    public init(_ hex: UInt32, alpha: Double = 1) {
        red = Double((hex >> 16) & 0xFF) / 255
        green = Double((hex >> 8) & 0xFF) / 255
        blue = Double(hex & 0xFF) / 255
        self.alpha = alpha
    }
    public var color: Color { Color(.sRGB, red: red, green: green, blue: blue, opacity: alpha) }
}

public struct SJDynamic: Sendable, Equatable {
    public let light: SJRGBA, dark: SJRGBA
    public func resolve(dark isDark: Bool) -> SJRGBA { isDark ? dark : light }
    /// 随系统外观自动切换的 SwiftUI Color。
    public var color: Color {
        #if canImport(UIKit)
        let l = light, d = dark
        return Color(uiColor: UIColor { $0.userInterfaceStyle == .dark
            ? UIColor(red: d.red, green: d.green, blue: d.blue, alpha: d.alpha)
            : UIColor(red: l.red, green: l.green, blue: l.blue, alpha: l.alpha) })
        #elseif canImport(AppKit)
        let l = light, d = dark
        return Color(nsColor: NSColor(name: nil) { appearance in
            appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
                ? NSColor(srgbRed: d.red, green: d.green, blue: d.blue, alpha: d.alpha)
                : NSColor(srgbRed: l.red, green: l.green, blue: l.blue, alpha: l.alpha) })
        #else
        return light.color
        #endif
    }
}

public struct SJCourseColor: Sendable, Equatable { public let bg: SJDynamic, ink: SJDynamic, bar: SJDynamic }

public struct SJTypeStyle: Sendable, Equatable {
    public let size: Double, lineHeight: Double, weight: Int, serif: Bool
    public var font: Font {
        let w: Font.Weight = weight >= 700 ? .bold : weight >= 600 ? .semibold : weight >= 500 ? .medium : .regular
        return .system(size: size, weight: w, design: serif ? .serif : .default)
    }
}

public enum SJColor {
    public static let bg = SJDynamic(light: SJRGBA(0xF2F4F7), dark: SJRGBA(0x0C0E13))
    public static let bgSunken = SJDynamic(light: SJRGBA(0xE7ECF2), dark: SJRGBA(0x12161E))
    public static let surface = SJDynamic(light: SJRGBA(0xFFFFFF), dark: SJRGBA(0x161A22))
    public static let surfaceRaised = SJDynamic(light: SJRGBA(0xFFFFFF), dark: SJRGBA(0x1E232E))
    public static let line = SJDynamic(light: SJRGBA(0xE3E7EE), dark: SJRGBA(0x252B38))
    public static let lineStrong = SJDynamic(light: SJRGBA(0xCBD3DF), dark: SJRGBA(0x3A4356))
    public static let control = SJDynamic(light: SJRGBA(0x707A8A), dark: SJRGBA(0x8D98AC))
    public static let ink = SJDynamic(light: SJRGBA(0x111827), dark: SJRGBA(0xF4F7FB))
    public static let ink2 = SJDynamic(light: SJRGBA(0x475467), dark: SJRGBA(0xC1C9D8))
    public static let ink3 = SJDynamic(light: SJRGBA(0x5A6577), dark: SJRGBA(0x9FA9BD))
    public static let accent = SJDynamic(light: SJRGBA(0x0063CC), dark: SJRGBA(0x6BB4FF))
    public static let accentFill = SJDynamic(light: SJRGBA(0x0063CC), dark: SJRGBA(0x1870DF))
    public static let accentFillPress = SJDynamic(light: SJRGBA(0x0051A8), dark: SJRGBA(0x287EEB))
    public static let onAccent = SJDynamic(light: SJRGBA(0xFFFFFF), dark: SJRGBA(0xFFFFFF))
    public static let accentSoft = SJDynamic(light: SJRGBA(0xE6F1FF), dark: SJRGBA(0x132B4A))
    public static let focus = SJDynamic(light: SJRGBA(0x0A84FF), dark: SJRGBA(0x4DA3FF))
    public static let ok = SJDynamic(light: SJRGBA(0x0E743B), dark: SJRGBA(0x6EE7B7))
    public static let okSoft = SJDynamic(light: SJRGBA(0xE2F6EA), dark: SJRGBA(0x0E3524))
    public static let warn = SJDynamic(light: SJRGBA(0x825200), dark: SJRGBA(0xFFCE45))
    public static let warnSoft = SJDynamic(light: SJRGBA(0xFFF3D6), dark: SJRGBA(0x433200))
    public static let bad = SJDynamic(light: SJRGBA(0xC62828), dark: SJRGBA(0xFF9A9A))
    public static let badSoft = SJDynamic(light: SJRGBA(0xFDECEC), dark: SJRGBA(0x4A1416))
    public static let info = SJDynamic(light: SJRGBA(0x0063CC), dark: SJRGBA(0x6BB4FF))
    public static let infoSoft = SJDynamic(light: SJRGBA(0xE6F1FF), dark: SJRGBA(0x132B4A))
    public static let hover = SJDynamic(light: SJRGBA(0x0F172A, alpha: 0.039), dark: SJRGBA(0xFFFFFF, alpha: 0.051))
    public static let press = SJDynamic(light: SJRGBA(0x0F172A, alpha: 0.078), dark: SJRGBA(0xFFFFFF, alpha: 0.094))
    public static let scrim = SJDynamic(light: SJRGBA(0x0F172A, alpha: 0.302), dark: SJRGBA(0x000000, alpha: 0.651))
    public static let cancelledBg = SJDynamic(light: SJRGBA(0xECEFF4), dark: SJRGBA(0x212734))
    public static let cancelledInk = SJDynamic(light: SJRGBA(0x5A6577), dark: SJRGBA(0x9FA9BD))
    public static let today = SJDynamic(light: SJRGBA(0x0063CC, alpha: 0.055), dark: SJRGBA(0x6BB4FF, alpha: 0.071))
    public static let nowLine = SJDynamic(light: SJRGBA(0x0071E3), dark: SJRGBA(0x4DA3FF))
    public static let skeleton = SJDynamic(light: SJRGBA(0xE6EAF0), dark: SJRGBA(0x1E232E))
    public static let skeletonHi = SJDynamic(light: SJRGBA(0xF3F5F8), dark: SJRGBA(0x283040))
    public static let glass = SJDynamic(light: SJRGBA(0xFFFFFF, alpha: 0.922), dark: SJRGBA(0x181C25, alpha: 0.902))
    public static let glassBorder = SJDynamic(light: SJRGBA(0x0F172A, alpha: 0.071), dark: SJRGBA(0xFFFFFF, alpha: 0.071))
    /// 课程色板（键 c0…c11 与 WidgetSnapshot.sessions[].color 对应）。
    public static let course: [SJCourseColor] = [
        SJCourseColor(bg: SJDynamic(light: SJRGBA(0xE6F0FF), dark: SJRGBA(0x1D324D)), ink: SJDynamic(light: SJRGBA(0x103566), dark: SJRGBA(0xDCEBFF)), bar: SJDynamic(light: SJRGBA(0x3478F6), dark: SJRGBA(0x6EAEFF))),
        SJCourseColor(bg: SJDynamic(light: SJRGBA(0xFCECE4), dark: SJRGBA(0x48291B)), ink: SJDynamic(light: SJRGBA(0x5A240A), dark: SJRGBA(0xFFE0D2)), bar: SJDynamic(light: SJRGBA(0xD26335), dark: SJRGBA(0xEE956B))),
        SJCourseColor(bg: SJDynamic(light: SJRGBA(0xDFF3EA), dark: SJRGBA(0x123B2D)), ink: SJDynamic(light: SJRGBA(0x074230), dark: SJRGBA(0xD0F3E2)), bar: SJDynamic(light: SJRGBA(0x14946E), dark: SJRGBA(0x52C79B))),
        SJCourseColor(bg: SJDynamic(light: SJRGBA(0xF3E8FA), dark: SJRGBA(0x3B2846)), ink: SJDynamic(light: SJRGBA(0x442155), dark: SJRGBA(0xF4E2FC)), bar: SJDynamic(light: SJRGBA(0x9A5EC0), dark: SJRGBA(0xCA94E6))),
        SJCourseColor(bg: SJDynamic(light: SJRGBA(0xECF2DC), dark: SJRGBA(0x2B3619)), ink: SJDynamic(light: SJRGBA(0x2C410D), dark: SJRGBA(0xE3EFC9)), bar: SJDynamic(light: SJRGBA(0x758E2B), dark: SJRGBA(0xA4BE5B))),
        SJCourseColor(bg: SJDynamic(light: SJRGBA(0xFCE9EC), dark: SJRGBA(0x4A262B)), ink: SJDynamic(light: SJRGBA(0x5B1E2A), dark: SJRGBA(0xFFE0E2)), bar: SJDynamic(light: SJRGBA(0xD0556B), dark: SJRGBA(0xF28B95))),
        SJCourseColor(bg: SJDynamic(light: SJRGBA(0xDEF1F2), dark: SJRGBA(0x0F3A3D)), ink: SJDynamic(light: SJRGBA(0x064044), dark: SJRGBA(0xCBF1F2)), bar: SJDynamic(light: SJRGBA(0x148E96), dark: SJRGBA(0x36C4C7))),
        SJCourseColor(bg: SJDynamic(light: SJRGBA(0xFCF0D8), dark: SJRGBA(0x422F13)), ink: SJDynamic(light: SJRGBA(0x503100), dark: SJRGBA(0xFAE5C4)), bar: SJDynamic(light: SJRGBA(0xBD7C0C), dark: SJRGBA(0xE0A54B))),
        SJCourseColor(bg: SJDynamic(light: SJRGBA(0xECEEFF), dark: SJRGBA(0x2E2E4E)), ink: SJDynamic(light: SJRGBA(0x2B2660), dark: SJRGBA(0xE5E6FF)), bar: SJDynamic(light: SJRGBA(0x6A64D4), dark: SJRGBA(0xA4A0FC))),
        SJCourseColor(bg: SJDynamic(light: SJRGBA(0xE1F2E4), dark: SJRGBA(0x1B3A23)), ink: SJDynamic(light: SJRGBA(0x154220), dark: SJRGBA(0xD5F0D9)), bar: SJDynamic(light: SJRGBA(0x32924B), dark: SJRGBA(0x7BC66B))),
        SJCourseColor(bg: SJDynamic(light: SJRGBA(0xF8E7F1), dark: SJRGBA(0x46273A)), ink: SJDynamic(light: SJRGBA(0x541E40), dark: SJRGBA(0xFFDEEF)), bar: SJDynamic(light: SJRGBA(0xBA5592), dark: SJRGBA(0xE48CC0))),
        SJCourseColor(bg: SJDynamic(light: SJRGBA(0xE0F1FC), dark: SJRGBA(0x113749)), ink: SJDynamic(light: SJRGBA(0x093C56), dark: SJRGBA(0xCDEEFD)), bar: SJDynamic(light: SJRGBA(0x168BB6), dark: SJRGBA(0x49BDEA)))
    ]
    /// "c3" → 第 3 号课程色；未知键回落到 c0。
    public static func course(_ key: String) -> SJCourseColor {
        if key.hasPrefix("c"), let i = Int(key.dropFirst()), course.indices.contains(i) { return course[i] }
        return course[0]
    }
}

public enum SJType {
    public enum Mobile {
        public static let largeTitle = SJTypeStyle(size: 28, lineHeight: 34, weight: 700, serif: false)
        public static let title1 = SJTypeStyle(size: 28, lineHeight: 34, weight: 600, serif: false)
        public static let title2 = SJTypeStyle(size: 22, lineHeight: 28, weight: 600, serif: false)
        public static let title3 = SJTypeStyle(size: 17, lineHeight: 24, weight: 600, serif: false)
        public static let body = SJTypeStyle(size: 16, lineHeight: 24, weight: 400, serif: false)
        public static let callout = SJTypeStyle(size: 15, lineHeight: 22, weight: 400, serif: false)
        public static let subhead = SJTypeStyle(size: 14, lineHeight: 20, weight: 400, serif: false)
        public static let footnote = SJTypeStyle(size: 13, lineHeight: 18, weight: 400, serif: false)
        public static let caption = SJTypeStyle(size: 12, lineHeight: 16, weight: 500, serif: false)
        public static let display = SJTypeStyle(size: 64, lineHeight: 64, weight: 500, serif: false)
    }
    public enum Desktop {
        public static let largeTitle = SJTypeStyle(size: 22, lineHeight: 28, weight: 600, serif: false)
        public static let title1 = SJTypeStyle(size: 28, lineHeight: 34, weight: 600, serif: false)
        public static let title2 = SJTypeStyle(size: 20, lineHeight: 26, weight: 600, serif: false)
        public static let title3 = SJTypeStyle(size: 16, lineHeight: 22, weight: 600, serif: false)
        public static let body = SJTypeStyle(size: 15, lineHeight: 22, weight: 400, serif: false)
        public static let callout = SJTypeStyle(size: 14, lineHeight: 20, weight: 400, serif: false)
        public static let subhead = SJTypeStyle(size: 13, lineHeight: 18, weight: 400, serif: false)
        public static let footnote = SJTypeStyle(size: 12, lineHeight: 16, weight: 400, serif: false)
        public static let caption = SJTypeStyle(size: 11, lineHeight: 14, weight: 500, serif: false)
        public static let display = SJTypeStyle(size: 64, lineHeight: 64, weight: 500, serif: false)
    }
}

public enum SJSpace {
    public static let s0: Double = 0
    public static let s1: Double = 4
    public static let s2: Double = 8
    public static let s3: Double = 12
    public static let s4: Double = 16
    public static let s5: Double = 20
    public static let s6: Double = 24
    public static let s8: Double = 32
    public static let s10: Double = 40
    public static let s12: Double = 48
    public static let s16: Double = 64
    public static let s0_5: Double = 2
    public static let s1_5: Double = 6
    public static let s2_5: Double = 10
    public static let s3_5: Double = 14
    public static let s4_5: Double = 18
}

public enum SJRadius {
    public static let xs: Double = 6
    public static let sm: Double = 10
    public static let md: Double = 12
    public static let field: Double = 16
    public static let lg: Double = 20
    public static let xl: Double = 24
    public static let sheet: Double = 32
    public static let pill: Double = 999
}

public enum SJLayout {
    public static let tabBarIos: Double = 60
    public static let tabBarAndroid: Double = 64
    public static let sidebar: Double = 256
    public static let sidebarCompact: Double = 72
    public static let titleBar: Double = 52
    public static let contentMax: Double = 1120
    public static let sheetMax: Double = 560
    public static let windowMinWidth: Double = 720
    public static let windowMinHeight: Double = 520
    public static let wideBreakpoint: Double = 760
    public static let hitTarget: Double = 44
    public static let hitTargetAndroid: Double = 48
    public static let gridPeriodCol: Double = 34
    public static let gridRow: Double = 58
    public static let gridRowCompact: Double = 50
    public static let gridHeader: Double = 44
    public static let cardPad: Double = 20
    public static let cardPadDesktop: Double = 24
    public static let sectionGap: Double = 28
    public static let rowMinHeight: Double = 52
    public static let rowMinHeightDesktop: Double = 46
    public static let navBarIos: Double = 56
    public static let navBarAndroid: Double = 60
    public static let navBarDesktop: Double = 64
    public static let edgeSwipe: Double = 24
}

public enum SJMotion {
    public static let instant: Double = 0.08
    public static let fast: Double = 0.14
    public static let base: Double = 0.2
    public static let slow: Double = 0.28
    public static let page: Double = 0.32
    public static let sheet: Double = 0.38
}

/// 弹簧预设（response 秒 / dampingFraction），与 Web UI 同一组数：`.spring(response:dampingFraction:)`。
public enum SJSpring {
    public static let iosNav: (response: Double, dampingFraction: Double) = (0.5, 1)
    public static let iosSheet: (response: Double, dampingFraction: Double) = (0.42, 0.86)
    public static let iosSnap: (response: Double, dampingFraction: Double) = (0.36, 0.9)
    public static let iosFade: (response: Double, dampingFraction: Double) = (0.3, 1)
    public static let androidNav: (response: Double, dampingFraction: Double) = (0.34, 0.86)
    public static let androidSheet: (response: Double, dampingFraction: Double) = (0.38, 0.82)
    public static let androidSnap: (response: Double, dampingFraction: Double) = (0.3, 0.78)
    public static let androidFade: (response: Double, dampingFraction: Double) = (0.22, 0.92)
    public static let desktopNav: (response: Double, dampingFraction: Double) = (0.28, 1)
    public static let desktopSheet: (response: Double, dampingFraction: Double) = (0.26, 1)
    public static let desktopSnap: (response: Double, dampingFraction: Double) = (0.24, 1)
    public static let desktopFade: (response: Double, dampingFraction: Double) = (0.16, 1)
}

/// 手势与转场的几何参数（比例或 pt），与 Web UI 同一组数。
public enum SJGesture {
    public static let sheetMedium: Double = 0.56
    public static let parallax: Double = 0.3
    public static let androidEnter: Double = 0.15
    public static let androidUnder: Double = 0.1
    public static let desktopEnter: Double = 24
}
