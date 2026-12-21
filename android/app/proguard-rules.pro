# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# Mantify's own native code (plugins found by name, the phone engine). Small, so kept whole.
-keep class com.mantify.app.** { *; }

# The phone engine's library (youtubedl-android: yt-dlp, Python, ffmpeg, QuickJS) and what it uses.
# Kept whole: it is set up through Kotlin objects and Jackson, which shrinking can break at run time.
-keep class com.yausername.** { *; }
-keep class com.fasterxml.jackson.** { *; }
# commons-compress makes its zip extra-field classes with Class.newInstance() (ExtraFieldUtils), and
# the library unzips Python and ffmpeg with it: without these rules, setting up the engine fails.
-keep class org.apache.commons.compress.** { *; }
-keep class org.apache.commons.io.** { *; }
-dontwarn com.fasterxml.jackson.databind.**
-dontwarn java.beans.**
-dontwarn org.apache.commons.compress.**
-dontwarn org.tukaani.xz.**
-dontwarn com.github.luben.zstd.**
-dontwarn org.brotli.dec.**
-dontwarn org.objectweb.asm.**
