package com.ginqo.opsstaffing.data

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.util.Locale

class QueryResultsTest {

    @Test fun parsesKpiRow() {
        val body = """{"results":[{"tables":[{"rows":[{"[k0]":42,"[k1]":0.8734,"[k2]":"87%","[k3]":null}]}]}]}"""
        val t = QueryResults.parse(body)
        assertEquals(listOf("[k0]", "[k1]", "[k2]", "[k3]"), t.columns)
        assertEquals("42", QueryResults.format(t.cell(0, "k0"), Locale.US))
        assertEquals("0.8734", QueryResults.format(t.cell(0, "k1"), Locale.US))
        assertEquals("87%", QueryResults.format(t.cell(0, "k2"), Locale.US))
        assertEquals("–", QueryResults.format(t.cell(0, "k3"), Locale.US))
    }

    @Test fun formatsLargeNumbersWithGrouping() {
        assertEquals("1,234,567", QueryResults.format(JsonPrimitive(1234567), Locale.US))
        assertEquals("12,346", QueryResults.format(JsonPrimitive(12345.67), Locale.US))
        assertEquals("–", QueryResults.format(JsonNull, Locale.US))
        assertEquals("Yes", QueryResults.format(JsonPrimitive(true), Locale.US))
    }

    @Test fun tableDataUsesShortColumnNamesAndKeepsColumnOrder() {
        val body = """{"results":[{"tables":[{"rows":[
            {"Client[Name]":"Acme","[Open]":3},
            {"Client[Name]":"Globex","[Open]":1}
        ]}]}]}"""
        val data = QueryResults.parse(body).toTableData(maxRows = 1, locale = Locale.US)
        assertEquals(listOf("Name", "Open"), data.columns)
        assertEquals(listOf(listOf("Acme", "3")), data.rows)
    }

    @Test fun columnsIncludeKeysOnlyPresentInLaterRows() {
        val body = """{"results":[{"tables":[{"rows":[{"T[a]":1},{"T[a]":2,"T[b]":3}]}]}]}"""
        val data = QueryResults.parse(body).toTableData(10, locale = Locale.US)
        assertEquals(listOf("a", "b"), data.columns)
        assertEquals(listOf(listOf("1", "–"), listOf("2", "3")), data.rows)
    }

    @Test fun capsColumnsForTheWidget() {
        val body = """{"results":[{"tables":[{"rows":[{"T[a]":1,"T[b]":2,"T[c]":3}]}]}]}"""
        val data = QueryResults.parse(body).toTableData(maxRows = 5, maxColumns = 2, locale = Locale.US)
        assertEquals(listOf("a", "b"), data.columns)
        assertEquals(listOf(listOf("1", "2")), data.rows)
        assertEquals(1, data.droppedColumns)
    }

    @Test fun smallRatiosKeepSignificantDigits() {
        assertEquals("0.004", QueryResults.format(JsonPrimitive(0.004), Locale.US))
        assertEquals("0.8734", QueryResults.format(JsonPrimitive(0.87341), Locale.US))
        assertEquals("1.5", QueryResults.format(JsonPrimitive(1.5), Locale.US))
        assertEquals("0", QueryResults.format(JsonPrimitive(0.0), Locale.US))
    }

    @Test fun emptyResultHasNoRows() {
        val t = QueryResults.parse("""{"results":[{"tables":[{"rows":[]}]}]}""")
        assertTrue(t.rows.isEmpty())
    }

    @Test fun surfacesPerQueryError() {
        val body = """{"results":[{"error":{"code":"DatasetExecuteQueriesError","message":"Query (1, 20) The value for 'Nope' cannot be determined."}}]}"""
        assertFailsWith("cannot be determined") { QueryResults.parse(body) }
    }

    @Test fun surfacesTopLevelPbiErrorDetails() {
        val body = """{"error":{"code":"DatasetExecuteQueriesError","pbi.error":{"code":"DatasetExecuteQueriesError",
            "details":[{"code":"DetailsMessage","detail":{"type":1,"value":"Query (1, 14) Failed to resolve name 'Foo'."}},
                       {"code":"AnalysisServicesErrorCode","detail":{"type":1,"value":"3241803776"}}]}}}"""
        assertFailsWith("Failed to resolve name 'Foo'") { QueryResults.parse(body) }
        try {
            QueryResults.parse(body)
        } catch (e: PowerBiQueryException) {
            assertTrue("numeric error code should be dropped: ${e.message}", !e.message!!.contains("3241803776"))
        }
    }

    @Test fun readsMeasuresAndSkipsHidden() {
        val body = """{"results":[{"tables":[{"rows":[
            {"[ID]":1,"[Name]":"Open Roles","[Table]":"Roles","[IsHidden]":false,"[DisplayFolder]":"","[FormatString]":"#,0"},
            {"[ID]":2,"[Name]":"Helper","[Table]":"Roles","[IsHidden]":true},
            {"[ID]":3,"[Name]":"Billable Hours","[Table]":"Time","[IsHidden]":false}
        ]}]}]}"""
        val m = QueryResults.measures(QueryResults.parse(body))
        assertEquals(listOf("Open Roles", "Billable Hours"), m.map { it.name })
        assertEquals("#,0", m.single { it.name == "Open Roles" }.formatString)
        assertEquals("", m.single { it.name == "Billable Hours" }.formatString)
    }

    @Test fun readsSemanticModelList() {
        val body = """{"@odata.context":"x","value":[{"id":"abc","name":"OPS Staffing Model","configuredBy":"x"},{"id":"def","name":"Other"}]}"""
        assertEquals(listOf(SemanticModel("abc", "OPS Staffing Model"), SemanticModel("def", "Other")), QueryResults.semanticModels(body))
    }

    @Test fun shortNameHandlesEscapedBrackets() {
        assertEquals("Rate [%]", QueryTable.shortName("T[Rate [%]]]"))
        assertEquals("plain", QueryTable.shortName("plain"))
    }

    private fun assertFailsWith(fragment: String, block: () -> Unit) {
        try {
            block()
            fail("Expected PowerBiQueryException")
        } catch (e: PowerBiQueryException) {
            assertTrue("'${e.message}' should contain '$fragment'", e.message!!.contains(fragment))
        }
    }
}
