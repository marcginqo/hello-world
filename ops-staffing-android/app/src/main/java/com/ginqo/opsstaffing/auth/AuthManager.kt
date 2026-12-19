package com.ginqo.opsstaffing.auth

import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.util.Base64
import com.ginqo.opsstaffing.BuildConfig
import com.microsoft.identity.client.AcquireTokenSilentParameters
import com.microsoft.identity.client.AuthenticationCallback
import com.microsoft.identity.client.IAccount
import com.microsoft.identity.client.IAuthenticationResult
import com.microsoft.identity.client.ISingleAccountPublicClientApplication
import com.microsoft.identity.client.PublicClientApplication
import com.microsoft.identity.client.SignInParameters
import com.microsoft.identity.client.exception.MsalException
import com.microsoft.identity.client.exception.MsalUiRequiredException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import kotlinx.serialization.json.addJsonObject
import java.io.File
import java.net.URLEncoder
import java.security.MessageDigest
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** The outcome of asking for a token without user interaction. */
sealed interface TokenResult {
    data class Success(val accessToken: String, val username: String) : TokenResult
    /** No account, or the user has to sign in again (expired session, consent needed, and so on). */
    data class SignInRequired(val reason: String) : TokenResult
    data class Failure(val message: String) : TokenResult
}

/**
 * Wraps MSAL in single-account mode. The MSAL config is written at runtime so that:
 *  - the client ID and tenant come from local.properties (through BuildConfig), and
 *  - the redirect URI uses the signature hash of the key that actually signed the build.
 */
class AuthManager(private val context: Context) {

    private val mutex = Mutex()
    @Volatile private var app: ISingleAccountPublicClientApplication? = null

    val isConfigured: Boolean
        get() = CLIENT_ID_REGEX.matches(BuildConfig.ENTRA_CLIENT_ID) &&
            BuildConfig.ENTRA_CLIENT_ID != "00000000-0000-0000-0000-000000000000"

    /** The redirect URI to register in Entra ID (Authentication > Add a platform > Android shows it in this form). */
    val redirectUri: String by lazy {
        "msauth://${context.packageName}/" + URLEncoder.encode(signatureHash, "UTF-8")
    }

    /** Base64 SHA-1 of the signing certificate. This is the "Signature hash" field in the Entra portal. */
    val signatureHash: String by lazy { computeSignatureHash(context) }

    private suspend fun app(): ISingleAccountPublicClientApplication {
        app?.let { return it }
        return mutex.withLock {
            app ?: withContext(Dispatchers.IO) {
                check(isConfigured) { "Set entra.clientId in local.properties and rebuild the app." }
                val file = File(context.noBackupFilesDir, "msal_config.json")
                file.writeText(msalConfigJson())
                PublicClientApplication.createSingleAccountPublicClientApplication(context, file)
            }.also { app = it }
        }
    }

    private fun msalConfigJson(): String {
        val tenant = BuildConfig.ENTRA_TENANT.ifBlank { "organizations" }
        val audience = when (tenant.lowercase()) {
            "organizations" -> buildJsonObject { put("type", "AzureADMultipleOrgs") }
            "common" -> buildJsonObject { put("type", "AzureADandPersonalMicrosoftAccount") }
            else -> buildJsonObject {
                put("type", "AzureADMyOrg")
                put("tenant_id", tenant)
            }
        }
        return buildJsonObject {
            put("client_id", BuildConfig.ENTRA_CLIENT_ID)
            put("authorization_user_agent", "DEFAULT")
            put("redirect_uri", redirectUri)
            put("account_mode", "SINGLE")
            put("broker_redirect_uri_registered", true)
            put("authorities", buildJsonArray {
                addJsonObject {
                    put("type", "AAD")
                    put("default", true)
                    put("audience", audience)
                }
            })
            putJsonObject("logging") {
                put("pii_enabled", false)
                put("log_level", if (BuildConfig.DEBUG) "INFO" else "WARNING")
            }
        }.let { Json.encodeToString(kotlinx.serialization.json.JsonObject.serializer(), it) }
    }

    /** The signed-in account, or null. Safe to call from any thread. */
    suspend fun currentAccount(): IAccount? {
        if (!isConfigured) return null
        return runCatching {
            val a = app()
            withContext(Dispatchers.IO) { a.currentAccount?.currentAccount }
        }.getOrNull()
    }

    /** Interactive sign-in. Call it from the foreground activity. */
    suspend fun signIn(activity: Activity, loginHint: String?): IAccount {
        val a = app()
        return suspendCancellableCoroutine { cont ->
            val params = SignInParameters.builder()
                .withActivity(activity)
                .withLoginHint(loginHint?.takeIf { it.isNotBlank() })
                .withScopes(SCOPES)
                .withCallback(object : AuthenticationCallback {
                    override fun onSuccess(result: IAuthenticationResult) {
                        if (cont.isActive) cont.resume(result.account)
                    }
                    override fun onError(exception: MsalException) {
                        if (cont.isActive) cont.resumeWithException(exception)
                    }
                    override fun onCancel() {
                        if (cont.isActive) cont.resumeWithException(SignInCancelledException())
                    }
                })
                .build()
            a.signIn(params)
        }
    }

    suspend fun signOut() {
        if (!isConfigured) return
        val a = app()
        withContext(Dispatchers.IO) { runCatching { a.signOut() } }
    }

    /** Gets a token from the cache or a refresh token, with no UI. Background work uses this. */
    suspend fun acquireTokenSilently(): TokenResult {
        if (!isConfigured) return TokenResult.SignInRequired("The app has no Entra client ID configured.")
        return try {
            val a = app()
            withContext(Dispatchers.IO) {
                val account = a.currentAccount?.currentAccount
                    ?: return@withContext TokenResult.SignInRequired("Not signed in")
                val params = AcquireTokenSilentParameters.Builder()
                    .forAccount(account)
                    .fromAuthority(account.authority)
                    .withScopes(SCOPES)
                    .build()
                val result = a.acquireTokenSilent(params)
                TokenResult.Success(result.accessToken, account.username)
            }
        } catch (e: MsalUiRequiredException) {
            TokenResult.SignInRequired(e.message ?: "Sign in again")
        } catch (e: MsalException) {
            TokenResult.Failure(e.message ?: e.errorCode)
        } catch (e: Exception) {
            TokenResult.Failure(e.message ?: e.javaClass.simpleName)
        }
    }

    class SignInCancelledException : Exception("Sign-in cancelled")

    companion object {
        /** Read access to semantic models: list them in a workspace and run executeQueries. */
        val SCOPES = listOf("https://analysis.windows.net/powerbi/api/Dataset.Read.All")

        private val CLIENT_ID_REGEX = Regex("^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$")

        @Suppress("DEPRECATION")
        fun computeSignatureHash(context: Context): String {
            val pm = context.packageManager
            val info = pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            val signing = info.signingInfo ?: error("The app has no signing info")
            val sig = if (signing.hasMultipleSigners()) signing.apkContentsSigners.first()
            else signing.signingCertificateHistory.first()
            val digest = MessageDigest.getInstance("SHA").digest(sig.toByteArray())
            return Base64.encodeToString(digest, Base64.NO_WRAP)
        }
    }
}
