package com.ginqo.opsstaffing.data

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

class PowerBiClientTest {
    private lateinit var server: MockWebServer
    private lateinit var client: PowerBiClient

    @Before fun setUp() {
        server = MockWebServer()
        server.start()
        client = PowerBiClient(baseUrl = server.url("/v1.0/myorg/"))
    }

    @After fun tearDown() = server.close()

    @Test fun executeQueryPostsDaxWithBearerToken() = runTest {
        server.enqueue(MockResponse.Builder().code(200).body("""{"results":[{"tables":[{"rows":[{"[k0]":5}]}]}]}""").build())
        val t = client.executeQuery("tok", "ws-1", "ds-1", "EVALUATE ROW(\"k0\", [X])")
        assertEquals(1, t.rows.size)
        val req = server.takeRequest()
        assertEquals("POST", req.method)
        assertEquals("/v1.0/myorg/groups/ws-1/datasets/ds-1/executeQueries", req.url.encodedPath)
        assertEquals("Bearer tok", req.headers["Authorization"])
        val body = Json.parseToJsonElement(req.body!!.utf8()).jsonObject
        assertEquals("EVALUATE ROW(\"k0\", [X])", body["queries"]!!.jsonArray[0].jsonObject["query"]!!.jsonPrimitive.content)
    }

    @Test fun listSemanticModelsHitsWorkspaceDatasets() = runTest {
        server.enqueue(MockResponse.Builder().code(200).body("""{"value":[{"id":"a","name":"OPS Staffing Model"}]}""").build())
        val models = client.listSemanticModels("tok", "ws-1")
        assertEquals("a", models.single().id)
        assertEquals("/v1.0/myorg/groups/ws-1/datasets", server.takeRequest().url.encodedPath)
    }

    @Test fun daxErrorOn400PutsPowerBiMessageFirst() = runTest {
        server.enqueue(
            MockResponse.Builder().code(400).body(
                """{"error":{"code":"DatasetExecuteQueriesError","pbi.error":{"details":[{"code":"DetailsMessage","detail":{"value":"Failed to resolve name 'Nope'."}}]}}}"""
            ).build()
        )
        try {
            client.executeQuery("tok", "ws", "ds", "EVALUATE ROW(\"k0\", [Nope])")
            fail("expected error")
        } catch (e: PowerBiQueryException) {
            assertEquals(400, e.httpCode)
            assertEquals("Failed to resolve name 'Nope'.", e.message!!.lineSequence().first())
        }
    }

    @Test fun httpErrorCarriesCodeAndHint() = runTest {
        server.enqueue(MockResponse.Builder().code(403).body("""{"error":{"code":"PowerBINotAuthorizedException"}}""").build())
        try {
            client.executeQuery("tok", "ws", "ds", "EVALUATE {1}")
            fail("expected error")
        } catch (e: PowerBiQueryException) {
            assertEquals(403, e.httpCode)
            assertTrue(e.message!!.contains("Build permission"))
            assertTrue(e.message!!.contains("PowerBINotAuthorizedException"))
        }
    }
}
