#include <jni.h>
#include <math.h>
#include <stdint.h>
#include <string.h>

#define CENTRE 2
#define FULL_SCALE 32768.0f
// -1 dBFS.
#define LIMIT 0.891f
#define HALF_POWER 0.70710678f
// The compressor's gain is worked out once a block, as the logarithms cost more than the rest of a frame.
#define CONTROL_FRAMES 32
// Low, medium and high use independent real compression curves.
// Downward compression only: quiet sound is never raised by night mode.
#define MAX_CHANNELS 12

enum { LEVEL, COMPRESSION, LIMITING, STATE_SIZE };

enum { L, R, C, LFE, LS, RS, BC, TFL, TFR, TBL, TBR };

// What each channel of Android's layouts is, by channel count.
static const int ROLES[MAX_CHANNELS + 1][MAX_CHANNELS] = {
    [3] = {L, R, C},
    [4] = {L, R, LS, RS},
    [5] = {L, R, C, LS, RS},
    [6] = {L, R, C, LFE, LS, RS},
    [7] = {L, R, C, LFE, LS, RS, BC},
    [8] = {L, R, C, LFE, LS, RS, LS, RS},
    [10] = {L, R, C, LFE, LS, RS, TFL, TFR, TBL, TBR},
    [12] = {L, R, C, LFE, LS, RS, LS, RS, TFL, TFR, TBL, TBR},
};

static float coefficient(float ms, int rate) {
    return 1.0f - expf(-1000.0f / (ms * (float)rate));
}

static float compressor_gain(float peak_level, int night) {
    const float threshold = night == 1 ? -15.0f : night == 2 ? -20.0f : -24.0f;
    const float ratio = night == 1 ? 2.0f : night == 2 ? 3.5f : 6.0f;
    const float over = 20.0f * log10f(fmaxf(peak_level, 1e-5f)) - threshold;
    // Unity below the threshold; attenuation above it. Overall boost is separate.
    return powf(10.0f, -fmaxf(over, 0.0f) * (1.0f - 1.0f / ratio) / 20.0f);
}

// Stereo, or 5.1 from 6.1 and up, at equal power and without the LFE in stereo.
static int mix_matrix(int channels, int outputs, float matrix[][MAX_CHANNELS]) {
    if (outputs != 2 && outputs != 6) return 0;
    memset(matrix, 0, sizeof(float) * MAX_CHANNELS * MAX_CHANNELS);
    const int five = outputs == 6;
    int surrounds = 0;
    for (int c = 0; c < channels; c++) surrounds += ROLES[channels][c] == LS;
    const float surround = five && surrounds == 1 ? 1.0f : HALF_POWER;
    for (int c = 0; c < channels; c++) {
        switch (ROLES[channels][c]) {
            case L: matrix[0][c] = 1.0f; break;
            case R: matrix[1][c] = 1.0f; break;
            case C:
                if (five) matrix[2][c] = 1.0f;
                else matrix[0][c] = matrix[1][c] = HALF_POWER;
                break;
            case LFE: if (five) matrix[3][c] = 1.0f; break;
            case LS: matrix[five ? 4 : 0][c] = surround; break;
            case RS: matrix[five ? 5 : 1][c] = surround; break;
            case BC:
                matrix[five ? 4 : 0][c] = five ? HALF_POWER : 0.5f;
                matrix[five ? 5 : 1][c] = five ? HALF_POWER : 0.5f;
                break;
            case TFL: matrix[0][c] = HALF_POWER; break;
            case TFR: matrix[1][c] = HALF_POWER; break;
            case TBL: matrix[five ? 4 : 0][c] = five ? HALF_POWER : 0.5f; break;
            case TBR: matrix[five ? 5 : 1][c] = five ? HALF_POWER : 0.5f; break;
        }
    }
    return 1;
}

JNIEXPORT jboolean JNICALL Java_io_github_viren070_aiostreams_exoplayer_audio_SoundShaper_nativeShape(
        JNIEnv *env, jclass cls, jobject input, jint input_offset, jint frames, jint input_channels, jintArray map_array,
        jint rate, jobject output, jint output_offset, jint outputs, jboolean float_output, jfloat centre,
        jint night, jfloat gain, jfloatArray state_array) {
    const uint8_t *in_base = (*env)->GetDirectBufferAddress(env, input);
    uint8_t *out_base = (*env)->GetDirectBufferAddress(env, output);
    jsize channels = (*env)->GetArrayLength(env, map_array);
    if (!in_base || !out_base || channels < 1 || channels > MAX_CHANNELS || outputs > channels) return JNI_FALSE;
    float matrix[MAX_CHANNELS][MAX_CHANNELS];
    const int mixing = outputs < channels;
    if (mixing && !mix_matrix(channels, outputs, matrix)) return JNI_FALSE;
    const int16_t *in = (const int16_t *)(in_base + input_offset);
    jint map[MAX_CHANNELS];
    float state[STATE_SIZE];
    (*env)->GetIntArrayRegion(env, map_array, 0, channels, map);
    (*env)->GetFloatArrayRegion(env, state_array, 0, STATE_SIZE, state);
    const float attack = coefficient(5.0f, rate), release = coefficient(400.0f, rate);
    const float limiter_release = coefficient(100.0f, rate);
    // Mixing adds channels together, so the limiter catches it too.
    const int limiting = mixing || centre != 1.0f || night || gain != 1.0f;
    float s[MAX_CHANNELS], mixed[MAX_CHANNELS];
    for (int i = 0; i < frames; i++) {
        const int16_t *frame = in + i * input_channels;
        for (int c = 0; c < channels; c++) {
            s[c] = frame[map[c]] / FULL_SCALE * (c == CENTRE ? centre : 1.0f);
        }
        // Stereo has no discrete centre. Boost only the signal common to both
        // channels; the difference (stereo width) is unchanged.
        if (channels == 2 && centre != 1.0f) {
            const float common = (s[0] + s[1]) * 0.5f * (centre - 1.0f);
            s[0] += common;
            s[1] += common;
        }
        const float *o = s;
        if (mixing) {
            for (int k = 0; k < outputs; k++) {
                float v = 0.0f;
                for (int c = 0; c < channels; c++) v += matrix[k][c] * s[c];
                mixed[k] = v;
            }
            o = mixed;
        }
        float frame_gain = 1.0f;
        if (limiting) {
            frame_gain = gain;
            if (night) {
                // Linked peak detector: a loud effect in any channel must count,
                // even with quiet/silent surround channels. Also catch downmix peaks.
                float detector = 0.0f;
                for (int c = 0; c < channels; c++) detector = fmaxf(detector, fabsf(s[c]));
                for (int k = 0; k < outputs; k++) detector = fmaxf(detector, fabsf(o[k]));
                state[LEVEL] += (detector - state[LEVEL]) * (detector > state[LEVEL] ? attack : release);
                if (i % CONTROL_FRAMES == 0) state[COMPRESSION] = compressor_gain(state[LEVEL], night);
                frame_gain *= state[COMPRESSION];
            } else {
                state[LEVEL] = 0.0f;
                state[COMPRESSION] = 1.0f;
            }
            float peak = 0.0f;
            for (int k = 0; k < outputs; k++) peak = fmaxf(peak, fabsf(o[k] * frame_gain));
            const float recovered = state[LIMITING] + (1.0f - state[LIMITING]) * limiter_release;
            state[LIMITING] = peak > LIMIT ? fminf(recovered, LIMIT / peak) : recovered;
            frame_gain *= state[LIMITING];
        } else {
            state[LIMITING] = 1.0f;
        }
        if (float_output) {
            float *out = (float *)out_base + output_offset + i * outputs;
            for (int k = 0; k < outputs; k++) out[k] = o[k] * frame_gain;
        } else {
            int16_t *out = (int16_t *)out_base + output_offset + i * outputs;
            for (int k = 0; k < outputs; k++) out[k] = (int16_t)fmaxf(-32768.0f, fminf(32767.0f, o[k] * frame_gain * FULL_SCALE));
        }
    }
    (*env)->SetFloatArrayRegion(env, state_array, 0, STATE_SIZE, state);
    return JNI_TRUE;
}
