package app.seans.cinema;

import android.content.Context;
import android.app.Dialog;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.drawable.StateListDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.List;
import java.util.function.IntConsumer;

/** Native equivalents of the control styles in docs/DESIGN.md. */
final class PlayerDesign {
    static final int BACKGROUND = 0xff0f1012;
    static final int SURFACE = 0xff18191c;
    static final int SECONDARY = 0xff222327;
    static final int PRESSED = 0xff2d2e33;
    static final int TEXT = 0xfff4f4f5;
    static final int MUTED = 0xffa5a6ad;
    static final int ACCENT = 0xffff8a1f;
    private static final int ON_ACCENT = 0xff1b0f04;
    private static final int[] DISABLED = {-android.R.attr.state_enabled};
    private static final int[] FOCUSED = {android.R.attr.state_focused};
    private static final int[] DEFAULT = {};

    private final Context context;
    private final boolean tv;

    PlayerDesign(Context context, boolean tv) {
        this.context = context;
        this.tv = tv;
    }

    int dp(int value) {
        return Math.round(context.getResources().getDisplayMetrics().density * value);
    }

    Drawable surface(int color, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(radius));
        return shape;
    }

    View action(int icon, String label, boolean showLabel, boolean primary) {
        int height = dp(tv ? (primary ? 56 : 52) : (primary ? 48 : 44));
        ColorStateList foreground = colors(primary);
        Drawable glyph = context.getDrawable(icon).mutate();
        glyph.setTintList(foreground);
        View control;
        if (showLabel) {
            Button button = new Button(context);
            button.setText(label);
            button.setAllCaps(false);
            button.setSingleLine();
            button.setTextColor(foreground);
            button.setTextSize(tv ? 16 : 14);
            button.setGravity(Gravity.CENTER);
            button.setMinWidth(0);
            button.setMinimumWidth(0);
            button.setCompoundDrawablesRelativeWithIntrinsicBounds(glyph, null, null, null);
            button.setCompoundDrawablePadding(dp(6));
            button.setPaddingRelative(dp(10), 0, dp(10), 0);
            control = button;
        } else {
            ImageButton button = new ImageButton(context);
            button.setImageDrawable(glyph);
            button.setPadding(0, 0, 0, 0);
            button.setMinimumWidth(height);
            button.setContentDescription(label);
            button.setTooltipText(label);
            control = button;
        }
        control.setMinimumHeight(height);
        control.setStateListAnimator(null);
        control.setBackgroundTintList(null);
        control.setBackground(background(primary, showLabel ? 12 : (tv ? 26 : 22)));
        control.setFocusable(true);
        return control;
    }

    void styleTransportButton(View view, boolean primary) {
        if(view instanceof android.widget.ImageView){
            android.widget.ImageView button=(android.widget.ImageView)view;
            button.setImageTintList(colors(primary));
            // Transport keys float over the picture: round, and only the play key is filled.
            button.setBackground(background(primary,40,primary ? ACCENT : 0x00000000));
            button.setStateListAnimator(null);
        }else if(view instanceof Button && view.getParent() instanceof View){
            Button button=(Button)view;
            // The seek keys are text buttons straight inside the transport row: give them their own round focus, not the row.
            button.setBackground(background(false,40,0x00000000));
            button.setTextColor(colors(false));
        }
    }

    void styleSwitch(android.widget.Switch view) {
        view.setTextColor(colors(false));
        view.setBackground(background(false,8,SURFACE));
        view.setPaddingRelative(dp(12),0,dp(12),0);
    }

    Panel beginDialog(String title) {
        return new Panel(title);
    }

    final class Panel extends Dialog {
        final LinearLayout body;
        private final boolean sheet;
        private View initialFocus;

        Panel(String title) {
            super(context);
            requestWindowFeature(Window.FEATURE_NO_TITLE);
            sheet=!tv && context.getResources().getConfiguration().smallestScreenWidthDp<600
                    && context.getResources().getConfiguration().orientation!=android.content.res.Configuration.ORIENTATION_LANDSCAPE;
            body=new LinearLayout(context);
            body.setOrientation(LinearLayout.VERTICAL);
            body.setPadding(dp(16),dp(sheet ? 8 : 16),dp(16),dp(16));
            body.setBackground(surface(SURFACE,22));
            if(sheet){
                View grip=new View(context);
                grip.setBackground(surface(MUTED,2));
                LinearLayout.LayoutParams gripLayout=new LinearLayout.LayoutParams(dp(32),dp(4));
                gripLayout.gravity=Gravity.CENTER_HORIZONTAL;
                gripLayout.bottomMargin=dp(4);
                body.addView(grip,gripLayout);
            }
            LinearLayout heading=new LinearLayout(context);
            heading.setGravity(Gravity.CENTER_VERTICAL);
            TextView name=new TextView(context);
            name.setText(title);
            name.setTextSize(tv ? 22 : 19);
            name.setTextColor(TEXT);
            heading.addView(name,new LinearLayout.LayoutParams(0,-2,1));
            View close=action(R.drawable.player_close,"Закрыть",false,false);
            close.setOnClickListener(view -> cancel());
            heading.addView(close);
            body.addView(heading,new LinearLayout.LayoutParams(-1,-2));
            setContentView(body);
            setCanceledOnTouchOutside(true);
            getWindow().setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        }

        void note(String message) {
            TextView note=new TextView(context);
            note.setTextColor(MUTED);
            note.setTextSize(tv ? 17 : 14);
            note.setText(message);
            note.setPadding(0,dp(8),0,dp(8));
            body.addView(note,new LinearLayout.LayoutParams(-1,-2));
        }

        void options(List<String> labels, int selected, IntConsumer choose) {
            ScrollView scroll=new ScrollView(context);
            LinearLayout list=new LinearLayout(context);
            list.setOrientation(LinearLayout.VERTICAL);
            int height=dp(tv ? 52 : 44);
            for(int i=0;i<labels.size();i++){
                if(i>0){
                    View divider=new View(context);
                    divider.setBackgroundColor(PRESSED);
                    list.addView(divider,new LinearLayout.LayoutParams(-1,dp(1)));
                }
                Button row=new Button(context);
                row.setText(labels.get(i));
                row.setAllCaps(false);
                row.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
                row.setPaddingRelative(dp(12),0,dp(12),0);
                row.setTextSize(tv ? 19 : 15);
                row.setTextColor(colors(false));
                row.setStateListAnimator(null);
                row.setBackgroundTintList(null);
                row.setBackground(background(false,8,SURFACE));
                final int index=i;
                row.setOnClickListener(view -> {
                    for(int j=0;j<list.getChildCount();j++){
                        if(list.getChildAt(j) instanceof Button) mark((Button) list.getChildAt(j),false);
                    }
                    mark(row,true);
                    choose.accept(index);
                });
                mark(row,i==selected);
                if(i==selected || initialFocus==null)initialFocus=row;
                list.addView(row,new LinearLayout.LayoutParams(-1,height));
            }
            scroll.addView(list,new ScrollView.LayoutParams(-1,-2));
            boolean landscape=context.getResources().getConfiguration().orientation==android.content.res.Configuration.ORIENTATION_LANDSCAPE;
            int maxHeight=Math.round(context.getResources().getDisplayMetrics().heightPixels*(landscape && !tv ? 0.34f : 0.40f));
            body.addView(scroll,new LinearLayout.LayoutParams(-1,
                    Math.min(labels.size()*(height+dp(1)),maxHeight)));
        }

        void addAction(int icon, String label, boolean primary, Runnable listener) {
            View control=action(icon,label,true,primary);
            control.setOnClickListener(view -> listener.run());
            LinearLayout.LayoutParams placement=new LinearLayout.LayoutParams(-1,-2);
            placement.topMargin=dp(8);
            body.addView(control,placement);
            if(initialFocus==null)initialFocus=control;
        }

        @Override public void show() {
            super.show();
            Window window=getWindow();
            window.setGravity(sheet ? Gravity.BOTTOM : Gravity.CENTER);
            int width=context.getResources().getDisplayMetrics().widthPixels;
            boolean landscape=!tv && context.getResources().getConfiguration().orientation==android.content.res.Configuration.ORIENTATION_LANDSCAPE;
            window.setLayout(sheet ? -1 : Math.min(width-dp(48),dp(tv ? 560 : landscape ? 360 : 480)),-2);
            if(tv && initialFocus!=null)initialFocus.requestFocus();
        }

        private void mark(Button row, boolean selected) {
            row.setSelected(selected);
            Drawable check=null;
            if(selected){
                check=context.getDrawable(R.drawable.player_check).mutate();
                check.setTintList(colors(false));
            }
            row.setCompoundDrawablesRelativeWithIntrinsicBounds(null,null,check,null);
        }
    }

    /** A plain text button in the player's colours: accent for the main choice, grey for the rest. */
    android.widget.Button textButton(String label, boolean primary) {
        android.widget.Button button=new android.widget.Button(context);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextSize(tv ? 20 : 16);
        button.setTextColor(colors(primary));
        button.setBackground(background(primary,dp(14)));
        button.setMinHeight(dp(tv ? 56 : 48));
        button.setPadding(dp(20),0,dp(20),0);
        button.setFocusable(true);
        button.setStateListAnimator(null);
        return button;
    }

    private ColorStateList colors(boolean primary) {
        return new ColorStateList(new int[][]{DISABLED, FOCUSED, DEFAULT},
                new int[]{MUTED, primary ? ON_ACCENT : BACKGROUND, primary ? ON_ACCENT : TEXT});
    }

    private Drawable background(boolean primary, int radius) {
        return background(primary,radius,SECONDARY);
    }

    private Drawable background(boolean primary, int radius, int normal) {
        StateListDrawable states = new StateListDrawable();
        states.addState(DISABLED, surface(normal==0 ? 0 : SURFACE, radius));
        GradientDrawable focused = (GradientDrawable) surface(primary ? ACCENT : TEXT, radius);
        if (primary) focused.setStroke(dp(3), TEXT);
        states.addState(FOCUSED, focused);
        states.addState(DEFAULT, surface(primary ? ACCENT : normal, radius));
        return new RippleDrawable(ColorStateList.valueOf(0x4473747c), states, null);
    }
}
