package com.adrifit.backend.common.security;

import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The key a client address is counted under in the per-IP limits. IPv4: the address itself. IPv6:
 * its /64 network, the block a single line (a home, a phone, a server) usually gets whole, so
 * rotating addresses inside it doesn't give fresh limits or fill the limiters with new keys.
 */
public final class IpKeys {

    /** Only hex digits, colons and dots, starting like an IPv6 literal: parsed without any DNS lookup. */
    private static final Pattern IPV6_LITERAL = Pattern.compile("[0-9a-fA-F:][0-9a-fA-F:.]*");
    private static final Pattern BRACKETED = Pattern.compile("\\[([^\\]]*)\\](:\\d+)?");
    private static final Pattern IPV4_WITH_PORT = Pattern.compile("(\\d{1,3}(?:\\.\\d{1,3}){3}):\\d+");

    private IpKeys() {
    }

    /** Anything that isn't an IP address (null, "unknown"...) is returned as it came. */
    public static String of(String address) {
        if (address == null) {
            return null;
        }
        String a = address.trim();
        // A proxy may report "[v6]:port" or "v4:port": the port never identifies the client.
        Matcher bracketed = BRACKETED.matcher(a);
        Matcher v4WithPort = IPV4_WITH_PORT.matcher(a);
        if (bracketed.matches()) {
            a = bracketed.group(1);
        } else if (v4WithPort.matches()) {
            return v4WithPort.group(1);
        }
        int zone = a.indexOf('%');
        if (zone >= 0) {
            a = a.substring(0, zone);
        }
        if (a.indexOf(':') < 0 || !IPV6_LITERAL.matcher(a).matches()) {
            return a.isEmpty() ? address : a;
        }
        try {
            InetAddress parsed = InetAddress.getByName(a);
            if (!(parsed instanceof Inet6Address)) {
                return parsed.getHostAddress();   // IPv4-mapped (::ffff:a.b.c.d): the IPv4 address
            }
            byte[] b = parsed.getAddress();
            return String.format("%x:%x:%x:%x::/64", word(b, 0), word(b, 2), word(b, 4), word(b, 6));
        } catch (UnknownHostException e) {
            return address;
        }
    }

    private static int word(byte[] bytes, int at) {
        return ((bytes[at] & 0xff) << 8) | (bytes[at + 1] & 0xff);
    }
}
