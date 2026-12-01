package com.wordquiz.longman.app;

import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // 网页把当前视图栈深度同步到这里。原生据此同步判断「是否还有上一级」，
    // 不乐观预减，深度始终以网页 paintView 时回调的真实值为准，避免连跳。
    public static class NavState {
        private volatile int depth = 1; // 栈深，恒 >=1（栈底为 home）
        @JavascriptInterface
        public void setCanGoBack(boolean v) { depth = v ? 2 : 1; } // 兼容旧调用
        @JavascriptInterface
        public void setDepth(int d) { depth = (d < 1) ? 1 : d; }
        public int getDepth() { return depth; }
    }

    private final NavState navState = new NavState();

    @Override
    protected void load() {
        super.load();
        WebView webView = (getBridge() != null) ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.addJavascriptInterface(navState, "WqNative");
        }
    }

    @Override
    public void onBackPressed() {
        WebView webView = (getBridge() != null) ? getBridge().getWebView() : null;
        // 深度 >1 说明还有上一级：让网页 doBack() 回退一级；网页回退后会把新深度同步回来。
        // 网页 doBack() 内部有重入保护，连续手势只会回退一次，不会把栈弹穿到主页。
        if (webView != null && navState.getDepth() > 1) {
            webView.evaluateJavascript("(function(){try{window.__wqGoBack&&__wqGoBack();}catch(e){}})()", null);
            return;
        }
        super.onBackPressed();
    }
}
