package com.nextmeeting.widget

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.TextView

/** Launcher screen: asks for calendar access and explains how to add the widget. */
class SetupActivity : Activity() {

    private lateinit var status: TextView
    private lateinit var action: Button

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_setup)
        status = findViewById(R.id.status)
        action = findViewById(R.id.action)
    }

    override fun onResume() {
        super.onResume()
        render()
        NextMeetingWidget.refreshAll(this)
    }

    private fun render() {
        if (CalendarRepository(this).hasPermission()) {
            status.setText(R.string.setup_ready)
            action.setText(R.string.done)
            action.setOnClickListener { finish() }
        } else {
            status.setText(R.string.setup_needs_permission)
            action.setText(R.string.grant_access)
            action.setOnClickListener {
                if (shouldShowRequestPermissionRationale(Manifest.permission.READ_CALENDAR) ||
                    !getPreferences(MODE_PRIVATE).getBoolean(ASKED, false)
                ) {
                    getPreferences(MODE_PRIVATE).edit().putBoolean(ASKED, true).apply()
                    requestPermissions(arrayOf(Manifest.permission.READ_CALENDAR), REQUEST)
                } else {
                    // Permanently denied: the system dialog won't show again, so open app settings.
                    startActivity(
                        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null))
                    )
                }
            }
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST && grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            NextMeetingWidget.refreshAll(this)
        }
        render()
    }

    private companion object {
        const val REQUEST = 1
        const val ASKED = "asked_permission"
    }
}
