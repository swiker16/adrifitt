package com.adrifit.backend.common.security;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** Per-IP limits count IPv4 addresses one by one and IPv6 per /64 network. */
class IpKeysTest {

    @Test
    void ipv4_isKeptAsItIs() {
        assertThat(IpKeys.of("203.0.113.7")).isEqualTo("203.0.113.7");
        assertThat(IpKeys.of(" 203.0.113.7 ")).isEqualTo("203.0.113.7");
        assertThat(IpKeys.of("203.0.113.7:51234")).isEqualTo("203.0.113.7");
    }

    @Test
    void ipv6_addressesOfOneSlash64_shareTheirKey() {
        String key = IpKeys.of("2001:db8:1:2::1");
        assertThat(key).isEqualTo("2001:db8:1:2::/64");
        // However they are written (Tomcat gives the long form, proxies often the short one).
        assertThat(IpKeys.of("2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd")).isEqualTo(key);
        assertThat(IpKeys.of("2001:DB8:1:2:0:0:0:ffff")).isEqualTo(key);
        assertThat(IpKeys.of("[2001:db8:1:2::99]")).isEqualTo(key);
        assertThat(IpKeys.of("[2001:db8:1:2::99]:443")).isEqualTo(key);
        assertThat(IpKeys.of("fe80:0:0:0:1:2:3:4%eth0")).isEqualTo("fe80:0:0:0::/64");

        assertThat(IpKeys.of("2001:db8:1:3::1")).isNotEqualTo(key);
        assertThat(IpKeys.of("0:0:0:0:0:0:0:1")).isEqualTo("0:0:0:0::/64");
    }

    @Test
    void ipv4MappedIpv6_isThatIpv4() {
        assertThat(IpKeys.of("::ffff:203.0.113.7")).isEqualTo("203.0.113.7");
    }

    @Test
    void anythingElse_comesBackUnchanged_withoutAnyLookup() {
        assertThat(IpKeys.of(null)).isNull();
        assertThat(IpKeys.of("unknown")).isEqualTo("unknown");
        assertThat(IpKeys.of("example.com")).isEqualTo("example.com");
        assertThat(IpKeys.of("2001:db8::zz")).isEqualTo("2001:db8::zz");
        assertThat(IpKeys.of(".:")).isEqualTo(".:");
        assertThat(IpKeys.of("1:2:3:4:5:6:7:8:9")).isEqualTo("1:2:3:4:5:6:7:8:9");
    }
}
