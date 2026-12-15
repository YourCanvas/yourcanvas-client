package ai.yourcanvas.app;

import android.view.WindowManager;
import androidx.core.view.ViewCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** A webview resized for the keyboard paints its new size a few frames late, so while the sheet is open the keyboard
 * slides over the page (adjustNothing). */
@CapacitorPlugin(name = "Sheet")
public class SheetPlugin extends Plugin {
    private Integer before;

    @PluginMethod
    public void keyboardOver(PluginCall call) {
        boolean over = Boolean.TRUE.equals(call.getBoolean("over", false));
        getActivity().runOnUiThread(() -> {
            android.view.Window window = getActivity().getWindow();
            if (before == null) before = window.getAttributes().softInputMode;
            window.setSoftInputMode(over ? (before & ~WindowManager.LayoutParams.SOFT_INPUT_MASK_ADJUST) | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING : before);
            // Capacitor's SystemBars reads the mode as the insets come: hand them out again.
            ViewCompat.requestApplyInsets(window.getDecorView());
            call.resolve();
        });
    }
}
