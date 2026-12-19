# MSAL / Microsoft identity common
-keep class com.microsoft.identity.** { *; }
-dontwarn com.microsoft.identity.**
-keep class com.nimbusds.** { *; }
-dontwarn com.nimbusds.**
-dontwarn edu.umd.cs.findbugs.annotations.**
-dontwarn com.google.errorprone.annotations.**
-dontwarn io.opentelemetry.**
-dontwarn org.bouncycastle.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**

# kotlinx.serialization keeps generated serializers for @Serializable classes
-keepattributes *Annotation*, InnerClasses
-keepclassmembers @kotlinx.serialization.Serializable class com.ginqo.opsstaffing.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
