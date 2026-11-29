package com.kpok.threefold;

import android.Manifest;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.nearby.Nearby;
import com.google.android.gms.nearby.connection.*;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;

@CapacitorPlugin(name = "ThreefoldNearby", permissions = {
    @Permission(alias = "location", strings = {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}),
    @Permission(alias = "coarseLocation", strings = {Manifest.permission.ACCESS_COARSE_LOCATION}),
    @Permission(alias = "bluetooth", strings = {Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_ADVERTISE}),
    @Permission(alias = "wifi", strings = {Manifest.permission.NEARBY_WIFI_DEVICES})
})
public class ThreefoldNearbyPlugin extends Plugin {
    private static final String SERVICE = "com.kpok.threefold.nearby";
    private static final int MAX_BYTES = 512;
    private final Set<String> discovered = new HashSet<>();
    private int generation;
    private String endpoint;
    private boolean connected;
    private boolean pendingVerification;
    private boolean active;

    private ConnectionsClient client() {
        return Nearby.getConnectionsClient(getContext());
    }

    private void emit(String event, String id, String key, String value) {
        JSObject data = new JSObject();
        data.put("endpointId", id);
        if (key != null) data.put(key, value);
        notifyListeners(event, data);
    }

    private void stopSession() {
        generation++;
        active = false;
        endpoint = null;
        pendingVerification = false;
        connected = false;
        discovered.clear();
        client().stopAdvertising();
        client().stopDiscovery();
        client().stopAllEndpoints();
    }

    private void onMain(Runnable action) {
        getActivity().runOnUiThread(action);
    }

    @PluginMethod public void start(PluginCall call) {
        onMain(() -> {
            stopSession();
            String role = call.getString("role");
            if (!"host".equals(role) && !"guest".equals(role)) {
                call.reject("Invalid Nearby role");
                return;
            }
            String[] required = Build.VERSION.SDK_INT >= 33 ? new String[]{"bluetooth", "wifi"} :
                Build.VERSION.SDK_INT >= 31 ? new String[]{"bluetooth", "location"} :
                Build.VERSION.SDK_INT >= 29 ? new String[]{"location"} : new String[]{"coarseLocation"};
            for (String alias : required) {
                if (getPermissionState(alias) != PermissionState.GRANTED) {
                    requestPermissionForAliases(required, call, "startAfterPermissions");
                    return;
                }
            }
            startAfterPermissions(call);
        });
    }

    @PermissionCallback private void startAfterPermissions(PluginCall call) {
        onMain(() -> {
            boolean granted = Build.VERSION.SDK_INT >= 33 ?
                getPermissionState("bluetooth") == PermissionState.GRANTED && getPermissionState("wifi") == PermissionState.GRANTED :
                Build.VERSION.SDK_INT >= 31 ?
                    getPermissionState("bluetooth") == PermissionState.GRANTED && getPermissionState("location") == PermissionState.GRANTED :
                    getPermissionState(Build.VERSION.SDK_INT >= 29 ? "location" : "coarseLocation") == PermissionState.GRANTED;
            if (!granted) {
                call.reject("Nearby permissions are required");
                return;
            }
            stopSession();
            int epoch = generation;
            active = true;
            if ("host".equals(call.getString("role"))) {
                client().startAdvertising("Threefold", SERVICE, lifecycle(epoch),
                    new AdvertisingOptions.Builder().setStrategy(Strategy.P2P_POINT_TO_POINT).build())
                    .addOnSuccessListener(ignored -> finishStart(call, epoch, true))
                    .addOnFailureListener(error -> finishStart(call, epoch, false));
            } else {
                client().startDiscovery(SERVICE, new EndpointDiscoveryCallback() {
                    @Override public void onEndpointFound(String id, DiscoveredEndpointInfo info) {
                        if (epoch != generation || !SERVICE.equals(info.getServiceId())) return;
                        if (discovered.size() >= 20 && !discovered.contains(id)) return;
                        discovered.add(id);
                        emit("found", id, null, null);
                    }

                    @Override public void onEndpointLost(String id) {
                        if (epoch != generation) return;
                        discovered.remove(id);
                        emit("lost", id, null, null);
                    }
                }, new DiscoveryOptions.Builder().setStrategy(Strategy.P2P_POINT_TO_POINT).build())
                    .addOnSuccessListener(ignored -> finishStart(call, epoch, true))
                    .addOnFailureListener(error -> finishStart(call, epoch, false));
            }
        });
    }

    private void finishStart(PluginCall call, int epoch, boolean ok) {
        if (epoch == generation && ok) call.resolve();
        else {
            if (epoch == generation) stopSession();
            call.reject("Nearby session could not start");
        }
    }

    private ConnectionLifecycleCallback lifecycle(int epoch) {
        return new ConnectionLifecycleCallback() {
            @Override public void onConnectionInitiated(String id, ConnectionInfo info) {
                if (epoch != generation) return;
                if (endpoint != null && !id.equals(endpoint)) {
                    client().rejectConnection(id);
                    return;
                }
                endpoint = id;
                pendingVerification = true;
                emit("verify", id, "code", info.getAuthenticationDigits());
            }

            @Override public void onConnectionResult(String id, ConnectionResolution result) {
                if (epoch != generation || !id.equals(endpoint)) return;
                pendingVerification = false;
                if (result.getStatus().isSuccess()) {
                    connected = true;
                    client().stopAdvertising();
                    client().stopDiscovery();
                    emit("connected", id, null, null);
                } else {
                    stopSession();
                    emit("disconnected", id, null, null);
                }
            }

            @Override public void onDisconnected(String id) {
                if (epoch != generation || !id.equals(endpoint)) return;
                stopSession();
                emit("disconnected", id, null, null);
            }
        };
    }

    @PluginMethod public void connect(PluginCall call) {
        onMain(() -> {
            String id = call.getString("endpointId");
            if (!active || endpoint != null || !discovered.contains(id)) {
                call.reject("Nearby endpoint is unavailable");
                return;
            }
            endpoint = id;
            int epoch = generation;
            client().requestConnection("Threefold", id, lifecycle(epoch))
                .addOnSuccessListener(ignored -> call.resolve())
                .addOnFailureListener(error -> {
                    if (epoch == generation && id.equals(endpoint)) endpoint = null;
                    call.reject("Nearby connection could not be requested");
                });
        });
    }

    @PluginMethod public void verify(PluginCall call) {
        onMain(() -> {
            String id = call.getString("endpointId");
            if (!pendingVerification || id == null || !id.equals(endpoint)) {
                call.reject("No matching Nearby verification");
                return;
            }
            pendingVerification = false;
            if (!Boolean.TRUE.equals(call.getBoolean("accept"))) {
                client().rejectConnection(id)
                    .addOnCompleteListener(task -> call.resolve());
                return;
            }
            int epoch = generation;
            client().acceptConnection(id, new PayloadCallback() {
                @Override public void onPayloadReceived(String sender, Payload payload) {
                    if (epoch != generation || !connected || !sender.equals(endpoint) || payload.getType() != Payload.Type.BYTES) return;
                    byte[] bytes = payload.asBytes();
                    if (bytes != null && bytes.length <= MAX_BYTES) {
                        emit("message", sender, "data", new String(bytes, StandardCharsets.UTF_8));
                    }
                }

                @Override public void onPayloadTransferUpdate(String sender, PayloadTransferUpdate update) {}
            }).addOnSuccessListener(ignored -> call.resolve())
              .addOnFailureListener(error -> call.reject("Nearby verification failed"));
        });
    }

    @PluginMethod public void send(PluginCall call) {
        onMain(() -> {
            String message = call.getString("data");
            byte[] bytes = message == null ? new byte[0] : message.getBytes(StandardCharsets.UTF_8);
            if (!connected || bytes.length == 0 || bytes.length > MAX_BYTES) {
                call.reject("Nearby message cannot be sent");
                return;
            }
            client().sendPayload(endpoint, Payload.fromBytes(bytes))
                .addOnSuccessListener(ignored -> call.resolve())
                .addOnFailureListener(error -> call.reject("Nearby send failed"));
        });
    }

    @PluginMethod public void stop(PluginCall call) {
        onMain(() -> {
            stopSession();
            call.resolve();
        });
    }

    @Override protected void handleOnDestroy() {
        stopSession();
    }
}
