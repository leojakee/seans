package app.seans.cinema;

import android.content.Context;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.media.MediaFormat;
import org.json.JSONObject;

/** Which release formats this device can decode at all: HEVC, 10-bit HEVC, AV1, VP9 and 4K. */
final class VideoSupport {
    private static String cached;

    private VideoSupport() {}

    static synchronized String json(Context context) {
        if (cached != null) return cached;
        boolean hevc = false, hevc10 = false, av1 = false, vp9 = false, uhd = false;
        try {
            for (MediaCodecInfo info : new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
                if (info.isEncoder()) continue;
                for (String type : info.getSupportedTypes()) {
                    MediaCodecInfo.CodecCapabilities caps;
                    try { caps = info.getCapabilitiesForType(type); } catch (IllegalArgumentException e) { continue; }
                    if (MediaFormat.MIMETYPE_VIDEO_HEVC.equalsIgnoreCase(type)) {
                        hevc = true;
                        for (MediaCodecInfo.CodecProfileLevel level : caps.profileLevels)
                            if (level.profile == MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10
                                    || level.profile == MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10HDR10) hevc10 = true;
                    } else if ("video/av01".equalsIgnoreCase(type)) av1 = true;
                    else if (MediaFormat.MIMETYPE_VIDEO_VP9.equalsIgnoreCase(type)) vp9 = true;
                    if ((MediaFormat.MIMETYPE_VIDEO_HEVC.equalsIgnoreCase(type) || MediaFormat.MIMETYPE_VIDEO_AVC.equalsIgnoreCase(type))
                            && caps.getVideoCapabilities() != null && caps.getVideoCapabilities().isSizeSupported(3840, 2160)) uhd = true;
                }
            }
            cached = new JSONObject().put("hevc", hevc).put("hevc10", hevc10).put("av1", av1).put("vp9", vp9).put("uhd", uhd).toString();
        } catch (Exception e) {
            return "{}"; // Unknown: nothing is marked.
        }
        return cached;
    }
}
