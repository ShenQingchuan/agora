package cc.dokduk.agora;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.webkit.CookieManager;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        int nightFlags = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean isDark = nightFlags == Configuration.UI_MODE_NIGHT_YES;
        int bgColor = isDark ? Color.parseColor("#1B1B1B") : Color.parseColor("#FFFFFF");

        EdgeToEdge.enable(
            this,
            isDark ? SystemBarStyle.dark(bgColor) : SystemBarStyle.light(bgColor, bgColor),
            isDark ? SystemBarStyle.dark(bgColor) : SystemBarStyle.light(bgColor, bgColor)
        );

        super.onCreate(savedInstanceState);

        getWindow().getDecorView().setBackgroundColor(bgColor);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setBackgroundColor(bgColor);
            CookieManager.getInstance().setAcceptThirdPartyCookies(getBridge().getWebView(), true);
        }
    }
}
