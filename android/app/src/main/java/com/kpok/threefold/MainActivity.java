package com.kpok.threefold;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle state) {
        registerPlugin(ThreefoldAdsPlugin.class);
        registerPlugin(ThreefoldNearbyPlugin.class);
        super.onCreate(state);
    }
}
