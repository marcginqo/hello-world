package com.ginqo.opsstaffing.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.addJsonObject
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * A small client for the Power BI REST API, which also serves Fabric semantic models.
 * Every call runs with the signed-in user's delegated token, so their permissions and any row-level security apply.
 */
class PowerBiClient(
    private val http: OkHttpClient = defaultHttp,
    private val baseUrl: HttpUrl = "https://api.powerbi.com/v1.0/myorg/".toHttpUrl(),
) {

    /** Semantic models the user can see in a workspace. Scope: Dataset.Read.All. */
    suspend fun listSemanticModels(token: String, workspaceId: String): List<SemanticModel> {
        val url = baseUrl.newBuilder()
            .addPathSegment("groups").addPathSegment(workspaceId.trim())
            .addPathSegment("datasets")
            .build()
        val body = send(Request.Builder().url(url).bearer(token).get().build())
        return QueryResults.semanticModels(body)
    }

    /**
     * Runs one DAX query: POST groups/{ws}/datasets/{id}/executeQueries.
     * The service allows about 100k rows or 1M values per query and 120 queries a minute per user.
     */
    suspend fun executeQuery(token: String, workspaceId: String, semanticModelId: String, dax: String): QueryTable {
        val url = baseUrl.newBuilder()
            .addPathSegment("groups").addPathSegment(workspaceId.trim())
            .addPathSegment("datasets").addPathSegment(semanticModelId.trim())
            .addPathSegment("executeQueries")
            .build()
        val payload = buildJsonObject {
            put("queries", buildJsonArray { addJsonObject { put("query", dax) } })
            put("serializerSettings", buildJsonObject { put("includeNulls", true) })
        }.toString()
        val body = send(
            Request.Builder().url(url).bearer(token)
                .post(payload.toRequestBody(JSON))
                .build()
        )
        return withContext(Dispatchers.Default) { QueryResults.parse(body) }
    }

    private suspend fun send(request: Request): String = withContext(Dispatchers.IO) {
        val response = http.newCall(request).await()
        response.use { r ->
            val text = r.body.string()
            if (!r.isSuccessful) {
                val parsed = runCatching {
                    QueryResults.errorMessage(
                        kotlinx.serialization.json.Json.parseToJsonElement(text)
                            .let { (it as? kotlinx.serialization.json.JsonObject)?.get("error") ?: it }
                    )
                }.getOrNull()
                throw PowerBiQueryException(describeHttpError(r.code, parsed), r.code)
            }
            text
        }
    }

    private fun describeHttpError(code: Int, detail: String?): String {
        val hint = when (code) {
            401 -> "Not authorized. Sign in again, and check that the app registration has the Power BI permission Dataset.Read.All."
            403 -> "Access denied. You need Build permission on the semantic model, and a Power BI admin must turn on the tenant setting \"Semantic Model Execute Queries REST API\"."
            404 -> "Workspace or semantic model not found. Check the workspace ID and model name."
            429 -> "Too many requests. Power BI allows about 120 queries a minute per user."
            else -> "Power BI returned HTTP $code."
        }
        return if (detail.isNullOrBlank()) hint else "$hint\n$detail"
    }

    private fun Request.Builder.bearer(token: String) = header("Authorization", "Bearer $token")

    companion object {
        private val JSON = "application/json; charset=utf-8".toMediaType()

        private val defaultHttp: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(20, TimeUnit.SECONDS)
                .readTimeout(90, TimeUnit.SECONDS)
                .callTimeout(120, TimeUnit.SECONDS)
                .build()
        }
    }
}

private suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    enqueue(object : Callback {
        override fun onResponse(call: Call, response: Response) = cont.resume(response)
        override fun onFailure(call: Call, e: IOException) {
            if (!cont.isCancelled) cont.resumeWithException(e)
        }
    })
    cont.invokeOnCancellation { runCatching { cancel() } }
}
