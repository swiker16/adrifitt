package com.adrifit.backend.notification;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.notification.service.PushEndpoints;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** The server only posts to the browsers' push services (no SSRF through a forged subscription). */
class PushEndpointsTest {

    @ParameterizedTest
    @ValueSource(strings = {
            "https://fcm.googleapis.com/fcm/send/dXk8Yv:APA91b",
            "https://jmt17.google.com/fcm/send/dXk8Yv:APA91b",
            "https://updates.push.services.mozilla.com/wpush/v2/gAAAAAB",
            "https://web.push.apple.com/QGuQyavXu",
            "https://api.push.apple.com/3/device/abc",
            "https://wns2-par02p.notify.windows.com/w/?token=BQYAAAB",
            "https://FCM.GoogleApis.com/fcm/send/x",
            "https://fcm.googleapis.com:443/fcm/send/x",
    })
    void browserPushServices_areAllowed(String endpoint) {
        assertThat(PushEndpoints.isAllowed(endpoint)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "",
            "not a url",
            "http://fcm.googleapis.com/fcm/send/x",
            "ftp://fcm.googleapis.com/x",
            "https://push.example/x",
            "https://localhost/x",
            "https://127.0.0.1/x",
            "https://169.254.169.254/latest/meta-data",
            "https://[::1]/x",
            "https://fcm.googleapis.com:8443/fcm/send/x",
            "https://user:pass@fcm.googleapis.com/fcm/send/x",
            "https://fcm.googleapis.com.evil.example/x",
            "https://fcm.googleapis.com./x",
            "https://evilfcm.googleapis.com/x",
            "https://storage.googleapis.com/x",
            "https://evilpush.apple.com/x",
            "https://push.apple.com.evil.example/x",
            "https://notify.windows.com.evil.example/x",
            "https://evil.example/https://fcm.googleapis.com/",
            "https://evil.example#@fcm.googleapis.com/",
            "https:///fcm/send/x",
    })
    void anythingElse_isRefused(String endpoint) {
        assertThat(PushEndpoints.isAllowed(endpoint)).isFalse();
    }
}
