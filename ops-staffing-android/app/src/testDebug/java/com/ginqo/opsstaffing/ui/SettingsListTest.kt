package com.ginqo.opsstaffing.ui

import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTextReplacement
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Debug variant only: createComposeRule needs ui-test-manifest, which is a debug dependency.
 *
 * A card's unsaved input must survive the busy state turning on and off. Before the fix, the busy bar
 * was inserted as the first list item, which shifted every card's key and reset e.g. the picked scope
 * column the moment its values started loading, so the values never showed and Save stayed disabled.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class SettingsListTest {
    @get:Rule val rule = createComposeRule()

    @Test fun unsavedInputSurvivesBusyToggle() {
        var busy by mutableStateOf(false)
        rule.setContent {
            SettingsList(
                busy = busy,
                sections = listOf(
                    SettingsSection("account") { Text("Account") },
                    SettingsSection("scope") {
                        var column by rememberSaveable { mutableStateOf("") }
                        TextField(column, { column = it }, Modifier.testTag("column"))
                    },
                ),
            )
        }
        rule.onNodeWithTag("column").performTextReplacement("'Scope'[Name]")

        busy = true
        rule.waitForIdle()
        rule.onNodeWithTag("busy").assertIsDisplayed()
        rule.onNodeWithTag("column").assertTextContains("'Scope'[Name]")

        busy = false
        rule.waitForIdle()
        rule.onNodeWithTag("column").assertTextContains("'Scope'[Name]")
    }
}
