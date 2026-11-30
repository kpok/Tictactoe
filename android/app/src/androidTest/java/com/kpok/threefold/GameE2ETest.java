package com.kpok.threefold;

import android.os.SystemClock;
import android.webkit.WebView;
import androidx.lifecycle.Lifecycle;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.Scanner;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import static androidx.test.espresso.web.sugar.Web.onWebView;
import static androidx.test.espresso.web.webdriver.DriverAtoms.findElement;
import static androidx.test.espresso.web.webdriver.DriverAtoms.webClick;
import static androidx.test.espresso.web.webdriver.Locator.CSS_SELECTOR;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.fail;

/** Functional tests exercise the installed APK's real Capacitor WebView, not a browser server. */
@RunWith(AndroidJUnit4.class)
public class GameE2ETest {
    private ActivityScenario<MainActivity> scenario;

    @Before public void startFresh() throws Exception {
        scenario = ActivityScenario.launch(MainActivity.class);
        ready();
        // Storage initialization can still be cold after the first DOM becomes visible.
        js("localStorage.clear(); sessionStorage.clear(); true", 30);
        scenario.recreate();
        ready();
        language("en");
        click("[data-mode='local']");
    }

    @After public void close() {
        if (scenario != null) scenario.close();
    }

    private String js(String expression) throws Exception {
        return js(expression, 5);
    }

    private String js(String expression, long timeoutSeconds) throws Exception {
        CompletableFuture<String> result = new CompletableFuture<>();
        scenario.onActivity(activity -> {
            WebView view = activity.getBridge().getWebView();
            view.evaluateJavascript(expression, result::complete);
        });
        return result.get(timeoutSeconds, TimeUnit.SECONDS);
    }

    private void await(String expression) throws Exception {
        await(expression, 15000, 5);
    }

    private void await(String expression, long timeoutMillis, long callbackTimeoutSeconds) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + timeoutMillis;
        while (SystemClock.elapsedRealtime() < deadline) {
            if ("true".equals(js("Boolean(" + expression + ")", callbackTimeoutSeconds))) return;
            SystemClock.sleep(80);
        }
        fail("WebView condition timed out: " + expression);
    }

    private void ready() throws Exception {
        // The first Chromium renderer starts cold on a freshly booted CI emulator.
        // Keep ordinary game assertions short; only startup receives this bounded budget.
        await("document.querySelectorAll('#board button').length === 9", 45000, 30);
    }

    private void click(String selector) {
        onWebView().withElement(findElement(CSS_SELECTOR, selector)).perform(webClick());
    }

    private void language(String code) throws Exception {
        js("document.getElementById('language').value='" + code + "'; document.getElementById('language').dispatchEvent(new Event('change')); true");
        await("document.documentElement.lang === '" + code + "'");
    }

    private void move(int square) throws Exception {
        click("#board button[data-index='" + square + "']");
        await("document.querySelectorAll('#board button')[" + square + "].dataset.mark !== ''");
    }

    @Test public void fifoRemovesOldestBeforeCheckingVictory() throws Exception {
        for (int square : new int[]{0,3,1,4,6,8,2}) move(square);
        assertEquals("true", js("document.querySelectorAll('#board button')[0].dataset.mark === ''"));
        assertEquals("true", js("document.querySelectorAll('#board button[data-mark=O]').length === 3 && document.getElementById('result').hidden"));
    }

    @Test public void victoryUpdatesScoreAndRematchStartsNewRound() throws Exception {
        for (int square : new int[]{0,3,1,4,2}) move(square);
        await("!document.getElementById('result').hidden && document.getElementById('o-score').textContent === '1'");
        click("#restart");
        await("document.querySelectorAll('#board button[data-mark=O]').length === 0 && document.getElementById('result').hidden");
    }

    @Test public void packagedAiWorkerRespondsOffline() throws Exception {
        click("[data-mode='ai']");
        move(4);
        await("document.querySelectorAll('#board button[data-mark=X]').length === 1");
        assertEquals("true", js("document.querySelectorAll('#board button')[4].dataset.mark === 'O'"));
    }

    @Test public void translationsFitAndOnlineVisibilityMatchesConfiguration() throws Exception {
        language("tl");
        assertEquals("true", js("parseFloat(getComputedStyle(document.querySelector('h1')).fontSize) <= 22"));
        language("id");
        assertEquals("true", js("document.documentElement.scrollWidth <= innerWidth"));
        boolean onlineConfigured;
        try (Scanner config = new Scanner(InstrumentationRegistry.getInstrumentation()
                .getTargetContext().getAssets().open("public/mobile-config.js"), "UTF-8")) {
            String declaration = config.nextLine();
            String prefix = "export const mobileApiOrigin = ";
            org.junit.Assert.assertTrue("Unexpected API asset format",
                    declaration.startsWith(prefix) && declaration.endsWith(";"));
            String literal = declaration.substring(prefix.length(), declaration.length() - 1);
            Object origin = new org.json.JSONTokener(literal).nextValue();
            org.junit.Assert.assertTrue("Expected a string API origin", origin instanceof String);
            onlineConfigured = !((String) origin).isEmpty();
        }
        assertEquals(Boolean.toString(!onlineConfigured),
                js("document.querySelector('[data-mode=online]').hidden"));
        assertEquals("true", js("!navigator.serviceWorker.controller"));
        js("window.Capacitor.nativePromise('ThreefoldAds','getState').then(s=>window.__adsState=s);true");
        await("window.__adsState && window.__adsState.mode === 'disabled' && !window.__adsState.initialized && window.__adsState.requests === 0");
        js("window.Capacitor.nativePromise('ThreefoldAds','setAge',{age:'under18'}).then(()=>window.Capacitor.nativePromise('ThreefoldAds','getState')).then(s=>window.__adsState=s);true");
        await("window.__adsState.age === 'under18' && !window.__adsState.initialized && window.__adsState.requests === 0");
        js("window.Capacitor.nativePromise('ThreefoldAds','reset');true");
    }

    @Test public void activityRestartPreservesGameLanguageAndFocusViewDoesNotReset() throws Exception {
        move(4);
        language("tl");
        scenario.moveToState(Lifecycle.State.CREATED);
        scenario.moveToState(Lifecycle.State.RESUMED);
        scenario.recreate();
        ready();
        await("document.documentElement.lang === 'tl' && document.querySelectorAll('#board button')[4].dataset.mark === 'O'");
        click("#fullscreen");
        await("document.body.classList.contains('focus-mode')");
        click("#fullscreen");
        await("!document.body.classList.contains('focus-mode')");
        assertEquals("true", js("document.querySelectorAll('#board button')[4].dataset.mark === 'O'"));
    }
}
