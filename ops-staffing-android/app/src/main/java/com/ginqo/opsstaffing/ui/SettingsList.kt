package com.ginqo.opsstaffing.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp

/** One card of the settings screen. [key] must be unique and stable. */
class SettingsSection(val key: String, val content: @Composable () -> Unit)

/**
 * The settings cards in a scrolling list, with a busy bar above it.
 *
 * Each card has a stable key, and the busy bar is not an item of the list. Lazy lists keep a card's
 * unsaved input (rememberSaveable) by item key; inserting a "busy" item at the top shifted every
 * index-based key, so cards lost what was typed or picked as soon as a query started.
 */
@Composable
fun SettingsList(busy: Boolean, sections: List<SettingsSection>, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxSize()) {
        Box(Modifier.fillMaxWidth().height(4.dp)) {
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth().testTag("busy"))
        }
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(sections, key = { it.key }) { it.content() }
        }
    }
}
