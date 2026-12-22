package com.ginqo.opsstaffing.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp

/** One card of the settings screen. [key] must be unique and stable. */
class SettingsSection(val key: String, val content: @Composable () -> Unit)

/**
 * The settings cards in a scrolling list, with a busy bar above it.
 *
 * Each card has a stable key, and the busy bar is not part of the list. An earlier version put a "busy"
 * item at the top of a lazy list, which shifted every card's position, so cards lost what was typed or
 * picked as soon as a query started.
 */
@Composable
fun SettingsList(busy: Boolean, sections: List<SettingsSection>, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxSize()) {
        Box(Modifier.fillMaxWidth().height(4.dp)) {
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth().testTag("busy"))
        }
        // A plain scrolling column, not a lazy list: a tab has only a few cards, and a lazy list drops the
        // unsaved input of cards scrolled off screen when the user switches to another tab and back.
        Column(
            modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            sections.forEach { section -> key(section.key) { section.content() } }
        }
    }
}
