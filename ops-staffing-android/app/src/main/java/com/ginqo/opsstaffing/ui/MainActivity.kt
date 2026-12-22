package com.ginqo.opsstaffing.ui

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.lifecycle.lifecycleScope
import com.ginqo.opsstaffing.graph
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    override fun onResume() {
        super.onResume()
        viewModel.reloadAccount()
        viewModel.refreshIfStale()
    }


    private val viewModel: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Light status and navigation bar icons on the navy background.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        setContent {
            OpsTheme {
                MainScreen(
                    viewModel = viewModel,
                    onSignIn = {
                        // The activity runs the interactive sign-in in its own scope, so the ViewModel never holds it.
                        lifecycleScope.launch { viewModel.signIn { graph.auth.signIn(this@MainActivity) } }
                    },
                )
            }
        }
    }
}
