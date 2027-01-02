package cc.dokduk.agora;

import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private AgoraSplashOverlay splashOverlay;

    private final class SplashBridge {
        @JavascriptInterface
        public void ready() {
            AgoraSplashOverlay overlay = splashOverlay;
            if (overlay != null) {
                overlay.dismiss();
            }
        }
    }

    private void syncOrientationLock(Configuration config) {
        // Lock phones (<600dp smallest width) to portrait; allow free rotation on foldables/tablets.
        boolean isLargeScreen = config.smallestScreenWidthDp >= 600;
        setRequestedOrientation(
            isLargeScreen
                ? ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        );
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        syncOrientationLock(getResources().getConfiguration());

        int nightFlags = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean isDark = nightFlags == Configuration.UI_MODE_NIGHT_YES;
        int bgColor = isDark ? Color.parseColor("#1B1B1B") : Color.parseColor("#FFFFFF");

        getWindow().getDecorView().setBackgroundColor(bgColor);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.setBackgroundColor(bgColor);
            webView.addJavascriptInterface(new SplashBridge(), "AgoraNativeSplash");
            CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
        }

        ViewGroup content = findViewById(android.R.id.content);
        if (content != null) {
            splashOverlay = new AgoraSplashOverlay(this, isDark);
            content.addView(
                splashOverlay,
                new ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
            );
        }
    }

    @Override
    public void onDestroy() {
        if (splashOverlay != null) {
            splashOverlay.destroyImmediately();
            splashOverlay = null;
        }
        super.onDestroy();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        syncOrientationLock(newConfig);
    }
}
