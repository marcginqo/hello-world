package com.ginqo.opsstaffing

import android.app.Application
import android.content.Context
import com.ginqo.opsstaffing.auth.AuthManager
import com.ginqo.opsstaffing.data.PowerBiClient
import com.ginqo.opsstaffing.data.Repository
import com.ginqo.opsstaffing.work.Refresher

/** Holds the app's singletons. Widgets, workers and the activity all get them from here. */
class OpsStaffingApp : Application() {
    val repository by lazy { Repository(this) }
    val auth by lazy { AuthManager(this, repository) }
    val powerBi by lazy { PowerBiClient() }
    val refresher by lazy { Refresher(this, repository, auth, powerBi) }
}

val Context.graph: OpsStaffingApp get() = applicationContext as OpsStaffingApp
