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

# Glance creates ActionCallback classes by reflection from a class name in the click intent.
# Its own consumer rule keeps the class but not the no-arg constructor that R8 full mode would remove.
-keep class * implements androidx.glance.appwidget.action.ActionCallback { <init>(); }

# WorkManager creates workers by reflection with (Context, WorkerParameters).
-keep class * extends androidx.work.ListenableWorker { <init>(android.content.Context, androidx.work.WorkerParameters); }
