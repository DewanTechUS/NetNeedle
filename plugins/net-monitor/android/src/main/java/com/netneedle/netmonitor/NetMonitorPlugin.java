package com.netneedle.netmonitor;

import android.Manifest;
import android.net.TrafficStats;
import android.os.Build;
import android.os.SystemClock;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Live, device-wide network counters for the NetNeedle monitor screen, plus the
 * optional status-bar speed meter. Rates are computed by the caller from two readings.
 */
@CapacitorPlugin(
    name = "NetMonitor",
    permissions = { @Permission(alias = NetMonitorPlugin.NOTIFICATIONS, strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class NetMonitorPlugin extends Plugin {

    static final String NOTIFICATIONS = "notifications";

    @PluginMethod
    public void getCounters(PluginCall call) {
        long rx = TrafficStats.getTotalRxBytes();
        long tx = TrafficStats.getTotalTxBytes();
        if (rx == TrafficStats.UNSUPPORTED || tx == TrafficStats.UNSUPPORTED) {
            call.reject("This device doesn't report network statistics.", "UNSUPPORTED");
            return;
        }
        JSObject out = new JSObject();
        out.put("rx", rx);
        out.put("tx", tx);
        out.put("mobileRx", Math.max(0, TrafficStats.getMobileRxBytes()));
        out.put("mobileTx", Math.max(0, TrafficStats.getMobileTxBytes()));
        out.put("t", SystemClock.elapsedRealtime());
        call.resolve(out);
    }

    @PluginMethod
    public void startStatusBarMeter(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState(NOTIFICATIONS) != PermissionState.GRANTED) {
            requestPermissionForAlias(NOTIFICATIONS, call, "notificationPermissionResult");
            return;
        }
        start(call);
    }

    @PermissionCallback
    private void notificationPermissionResult(PluginCall call) {
        if (getPermissionState(NOTIFICATIONS) == PermissionState.GRANTED) {
            start(call);
        } else {
            call.reject("Notifications are turned off for NetNeedle, so the speed can't be shown in the status bar.", "PERMISSION_DENIED");
        }
    }

    private void start(PluginCall call) {
        try {
            SpeedMeterService.setEnabled(getContext(), true);
            SpeedMeterService.start(getContext());
            call.resolve(status(true));
        } catch (Exception e) {
            SpeedMeterService.setEnabled(getContext(), false);
            call.reject("Couldn't start the status-bar meter: " + e.getMessage(), "START_FAILED", e);
        }
    }

    @PluginMethod
    public void stopStatusBarMeter(PluginCall call) {
        SpeedMeterService.setEnabled(getContext(), false);
        SpeedMeterService.stop(getContext());
        call.resolve(status(false));
    }

    @PluginMethod
    public void getStatusBarMeter(PluginCall call) {
        call.resolve(status(SpeedMeterService.isEnabled(getContext())));
    }

    private JSObject status(boolean enabled) {
        JSObject out = new JSObject();
        out.put("enabled", enabled);
        out.put("supported", true);
        return out;
    }
}
