package cc.dokduk.agora;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.PathInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.content.res.ResourcesCompat;

/**
 * Pixel-aligned native splash overlay bridging Android 12+ SplashScreen and remote WebView paint.
 * Renders the bare Agora crest mark, Instrument Serif Italic wordmark, and indeterminate shimmer bar.
 */
final class AgoraSplashOverlay extends FrameLayout {

    private static final long FALLBACK_DISMISS_MS = 4500L;
    private static final long EXIT_DURATION_MS = 220L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final HairlineShimmerView shimmerView;
    private final Runnable fallbackDismiss = this::dismiss;
    private boolean dismissed = false;

    AgoraSplashOverlay(Context context, boolean isDark) {
        super(context);

        int bgColor = isDark ? Color.parseColor("#1B1B1B") : Color.parseColor("#FFFFFF");
        int fgColor = isDark ? Color.parseColor("#FFFFFF") : Color.parseColor("#1B1B1B");

        setBackgroundColor(bgColor);
        setClickable(true);
        setFocusable(true);
        setElevation(dp(24f));

        LinearLayout column = new LinearLayout(context);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);
        column.setTranslationY(-dp(10f));

        ImageView logo = new ImageView(context);
        logo.setImageResource(R.drawable.ic_agora_brand_mark);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(dpInt(72f), dpInt(72f));
        column.addView(logo, logoParams);

        TextView title = new TextView(context);
        title.setText("Agora");
        title.setTextColor(fgColor);
        title.setAlpha(0.94f);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30f);
        title.setIncludeFontPadding(false);
        Typeface font = ResourcesCompat.getFont(context, R.font.instrument_serif_italic);
        if (font != null) {
            title.setTypeface(font);
        } else {
            title.setTypeface(Typeface.SERIF, Typeface.ITALIC);
        }
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        titleParams.topMargin = dpInt(10f);
        column.addView(title, titleParams);

        shimmerView = new HairlineShimmerView(context, isDark);
        LinearLayout.LayoutParams shimmerParams = new LinearLayout.LayoutParams(dpInt(112f), dpInt(2.5f));
        shimmerParams.topMargin = dpInt(20f);
        column.addView(shimmerView, shimmerParams);

        FrameLayout.LayoutParams colParams = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.CENTER
        );
        addView(column, colParams);

        mainHandler.postDelayed(fallbackDismiss, FALLBACK_DISMISS_MS);
    }

    void dismiss() {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            mainHandler.post(this::dismiss);
            return;
        }
        if (dismissed) return;
        dismissed = true;
        mainHandler.removeCallbacks(fallbackDismiss);
        shimmerView.stop();

        animate()
            .alpha(0f)
            .scaleX(1.03f)
            .scaleY(1.03f)
            .setDuration(EXIT_DURATION_MS)
            .setInterpolator(new DecelerateInterpolator())
            .setListener(new AnimatorListenerAdapter() {
                @Override
                public void onAnimationEnd(Animator animation) {
                    detach();
                }

                @Override
                public void onAnimationCancel(Animator animation) {
                    detach();
                }
            })
            .start();
    }

    void destroyImmediately() {
        dismissed = true;
        mainHandler.removeCallbacks(fallbackDismiss);
        shimmerView.stop();
        animate().cancel();
        detach();
    }

    private void detach() {
        if (getParent() instanceof ViewGroup) {
            ((ViewGroup) getParent()).removeView(this);
        }
    }

    private float dp(float value) {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            getResources().getDisplayMetrics()
        );
    }

    private int dpInt(float value) {
        return Math.max(1, Math.round(dp(value)));
    }

    private static final class HairlineShimmerView extends View {
        private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint shimmerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF trackRect = new RectF();
        private final RectF shimmerRect = new RectF();
        private final int peakColor;
        private final ValueAnimator animator;
        private float progress = 0f;

        HairlineShimmerView(Context context, boolean isDark) {
            super(context);
            trackPaint.setColor(isDark ? Color.argb(36, 255, 255, 255) : Color.argb(28, 0, 0, 0));
            peakColor = isDark ? Color.argb(235, 255, 255, 255) : Color.argb(224, 27, 27, 27);

            animator = ValueAnimator.ofFloat(0f, 1f);
            animator.setDuration(1150L);
            animator.setRepeatCount(ValueAnimator.INFINITE);
            animator.setInterpolator(new PathInterpolator(0.4f, 0f, 0.2f, 1f));
            animator.addUpdateListener((anim) -> {
                progress = (float) anim.getAnimatedValue();
                invalidate();
            });
        }

        @Override
        protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            if (!animator.isStarted()) {
                animator.start();
            }
        }

        @Override
        protected void onDetachedFromWindow() {
            stop();
            super.onDetachedFromWindow();
        }

        void stop() {
            if (animator.isRunning() || animator.isStarted()) {
                animator.cancel();
            }
        }

        @Override
        protected void onDraw(Canvas canvas) {
            float w = getWidth();
            float h = getHeight();
            if (w <= 0f || h <= 0f) return;

            float radius = h / 2f;
            trackRect.set(0f, 0f, w, h);
            canvas.drawRoundRect(trackRect, radius, radius, trackPaint);

            float segW = w * 0.44f;
            float startX = -segW + (w + segW * 2f) * progress;
            float endX = startX + segW;
            shimmerPaint.setShader(new LinearGradient(
                startX,
                0f,
                endX,
                0f,
                new int[]{Color.TRANSPARENT, peakColor, Color.TRANSPARENT},
                new float[]{0f, 0.5f, 1f},
                Shader.TileMode.CLAMP
            ));

            canvas.save();
            canvas.clipRect(trackRect);
            shimmerRect.set(startX, 0f, endX, h);
            canvas.drawRoundRect(shimmerRect, radius, radius, shimmerPaint);
            canvas.restore();
        }
    }
}
