package com.ginqo.opsstaffing.auth

import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.util.Base64
import com.ginqo.opsstaffing.BuildConfig
import com.ginqo.opsstaffing.data.AppConfig
import com.ginqo.opsstaffing.data.Repository
import com.microsoft.identity.client.AcquireTokenSilentParameters
import com.microsoft.identity.client.AuthenticationCallback
import com.microsoft.identity.client.IAccount
import com.microsoft.identity.client.IAuthenticationResult
import com.microsoft.identity.client.ISingleAccountPublicClientApplication
import com.microsoft.identity.client.PublicClientApplication
import com.microsoft.identity.client.SignInParameters
import com.microsoft.identity.client.exception.MsalException
import com.microsoft.identity.client.exception.MsalUiRequiredException
import kotlinx.coroutines.CancellationException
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
 *  - the client ID and tenant come from the in-app settings (which default to local.properties), and
 *  - the redirect URI uses the signature hash of the key that actually signed the build.
 */
class AuthManager(private val context: Context, private val repository: Repository) {

    private val mutex = Mutex()
    /** The MSAL app and the client ID + tenant it was built for. It's rebuilt when either changes. */
    @Volatile private var app: Pair<AuthSettings, ISingleAccountPublicClientApplication>? = null

    private data class AuthSettings(val clientId: String, val tenant: String)

    private fun AppConfig.authSettings() = AuthSettings(clientId.trim(), tenant.trim().ifBlank { "organizations" })

    /** The redirect URI to register in Entra ID (Authentication > Add a platform > Android shows it in this form). */
    val redirectUri: String by lazy {
        "msauth://${context.packageName}/" + URLEncoder.encode(signatureHash, "UTF-8")
    }

    /** Base64 SHA-1 of the signing certificate. This is the "Signature hash" field in the Entra portal. */
    val signatureHash: String by lazy { computeSignatureHash(context) }

    private suspend fun app(): ISingleAccountPublicClientApplication {
        val settings = repository.currentConfig().authSettings()
        app?.let { (s, a) -> if (s == settings) return a }
        return mutex.withLock {
            app?.let { (s, a) -> if (s == settings) return@withLock a }
            withContext(Dispatchers.IO) {
                check(isValidClientId(settings.clientId)) { "Enter the Application (client) ID of your Entra app registration first." }
                val file = File(context.noBackupFilesDir, "msal_config.json")
                file.writeText(msalConfigJson(settings))
                PublicClientApplication.createSingleAccountPublicClientApplication(context, file)
            }.also { app = settings to it }
        }
    }

    private fun msalConfigJson(settings: AuthSettings): String {
        val tenant = settings.tenant
        val audience = when (tenant.lowercase()) {
            "organizations" -> buildJsonObject { put("type", "AzureADMultipleOrgs") }
            "common" -> buildJsonObject { put("type", "AzureADandPersonalMicrosoftAccount") }
            else -> buildJsonObject {
                put("type", "AzureADMyOrg")
                put("tenant_id", tenant)
            }
        }
        return buildJsonObject {
            put("client_id", settings.clientId)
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
        if (!isConfigured()) return null
        return try {
            val a = app()
            withContext(Dispatchers.IO) { a.currentAccount?.currentAccount }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        }
    }

    /**
     * Interactive sign-in. Call it from the foreground activity.
     * If MSAL still holds an account whose session expired, this re-authenticates that account with signInAgain:
     * single-account signIn() refuses while an account exists.
     */
    suspend fun signIn(activity: Activity): IAccount {
        val a = app()
        val existing = withContext(Dispatchers.IO) { a.currentAccount?.currentAccount }
        return suspendCancellableCoroutine { cont ->
            val params = SignInParameters.builder()
                .withActivity(activity)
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
            if (existing != null) a.signInAgain(params) else a.signIn(params)
        }
    }

    /** Signs out of MSAL. Throws if MSAL couldn't remove the account, for example because of a broker error. */
    suspend fun signOut() {
        if (!isConfigured()) return
        val a = app()
        val removed = withContext(Dispatchers.IO) { a.signOut() }
        if (!removed && withContext(Dispatchers.IO) { a.currentAccount?.currentAccount } != null) {
            throw IllegalStateException("Couldn't sign out. Try again.")
        }
    }

    /** Gets a token from the cache or a refresh token, with no UI. Background work uses this. */
    suspend fun acquireTokenSilently(): TokenResult {
        if (!isConfigured()) return TokenResult.SignInRequired("The app has no Entra client ID yet.")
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
        } catch (e: CancellationException) {
            throw e
        } catch (e: MsalUiRequiredException) {
            TokenResult.SignInRequired(e.message ?: "Sign in again")
        } catch (e: MsalException) {
            TokenResult.Failure(e.message ?: e.errorCode)
        } catch (e: Exception) {
            TokenResult.Failure(e.message ?: e.javaClass.simpleName)
        }
    }

    /** True when a valid-looking client ID has been entered. */
    suspend fun isConfigured(): Boolean = isValidClientId(repository.currentConfig().clientId)

    class SignInCancelledException : Exception("Sign-in cancelled")

    companion object {
        /** Read access to semantic models: list them in a workspace and run executeQueries. */
        val SCOPES = listOf("https://analysis.windows.net/powerbi/api/Dataset.Read.All")

        private val CLIENT_ID_REGEX = Regex("^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$")

        fun isValidClientId(id: String): Boolean =
            CLIENT_ID_REGEX.matches(id.trim()) && id.trim() != "00000000-0000-0000-0000-000000000000"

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
