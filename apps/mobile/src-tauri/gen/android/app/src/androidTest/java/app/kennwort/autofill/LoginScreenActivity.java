package app.kennwort.autofill;

import android.app.Activity;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.widget.EditText;
import android.widget.LinearLayout;

/**
 * K-802: a plain login form, as another app on the phone would show it. In Java: it runs in the
 * test APK's own process, and that APK leaves out what Kennwort's already holds, Kotlin's runtime
 * included.
 */
public class LoginScreenActivity extends Activity {
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    LinearLayout form = new LinearLayout(this);
    form.setOrientation(LinearLayout.VERTICAL);
    form.setFitsSystemWindows(true);
    form.addView(field(View.AUTOFILL_HINT_USERNAME, InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS));
    form.addView(field(View.AUTOFILL_HINT_PASSWORD, InputType.TYPE_TEXT_VARIATION_PASSWORD));
    setContentView(form);
  }

  private EditText field(String autofillHint, int variation) {
    EditText field = new EditText(this);
    field.setAutofillHints(autofillHint);
    field.setInputType(InputType.TYPE_CLASS_TEXT | variation);
    return field;
  }
}
