//! Device-wide network counters and the tray speed icon.

use serde::Serialize;
use std::time::Instant;
use sysinfo::Networks;

/// One reading, in the same shape the Android and iOS plugins return.
#[derive(Clone, Copy, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Counters {
    /// Bytes received / sent since NetNeedle started. Never jumps when adapters come and go.
    pub rx: u64,
    pub tx: u64,
    /// Bytes received / sent since the computer started (as reported by the OS).
    pub boot_rx: u64,
    pub boot_tx: u64,
    /// Milliseconds since NetNeedle started.
    pub t: f64,
}

pub struct Sampler {
    networks: Networks,
    started: Instant,
    rx: u64,
    tx: u64,
}

impl Sampler {
    pub fn new() -> Self {
        let networks = Networks::new_with_refreshed_list()
            .or_else(|_| Networks::new())
            .expect("network statistics are unavailable");
        Sampler { networks, started: Instant::now(), rx: 0, tx: 0 }
    }

    pub fn sample(&mut self) -> Counters {
        self.networks.refresh(true);
        let (mut boot_rx, mut boot_tx) = (0u64, 0u64);
        for (name, data) in self.networks.iter() {
            if !counted(&name.to_string_lossy()) {
                continue;
            }
            // received()/transmitted() are the bytes since the previous refresh.
            self.rx = self.rx.saturating_add(data.received());
            self.tx = self.tx.saturating_add(data.transmitted());
            boot_rx = boot_rx.saturating_add(data.total_received());
            boot_tx = boot_tx.saturating_add(data.total_transmitted());
        }
        Counters {
            rx: self.rx,
            tx: self.tx,
            boot_rx,
            boot_tx,
            t: self.started.elapsed().as_secs_f64() * 1000.0,
        }
    }
}

/// Leaves out loopback, VPN tunnels, containers and VMs, whose traffic is
/// already counted on the real adapter (counting both would double it).
fn counted(name: &str) -> bool {
    const SKIP: &[&str] = &[
        "loopback", "veth", "docker", "br-", "virbr", "vmnet", "vboxnet", "vethernet",
        "utun", "tun", "tap", "wg", "awdl", "llw", "bridge", "gif", "stf", "anpi", "zt", "tailscale",
    ];
    let n = name.to_lowercase();
    // "lo" / "lo0" exactly; plain prefix matching would also hide "Local Area Connection".
    let loopback = n == "lo" || n == "lo0";
    !loopback && !SKIP.iter().any(|p| n.starts_with(p))
}

/// 1234567.0 → "1.2 MB/s" (1 KB = 1000 bytes, matching the app).
pub fn format_rate(bytes_per_sec: f64) -> String {
    let (value, unit) = split(bytes_per_sec);
    format!("{value} {unit}/s")
}

fn split(bytes_per_sec: f64) -> (String, &'static str) {
    const UNITS: [&str; 4] = ["B", "KB", "MB", "GB"];
    let mut v = bytes_per_sec.max(0.0);
    let mut i = 0;
    while v >= 999.5 && i < UNITS.len() - 1 {
        v /= 1000.0;
        i += 1;
    }
    let value = if v < 10.0 && i > 0 { format!("{v:.1}") } else { format!("{}", v.round() as u64) };
    (value, UNITS[i])
}

// ---- Tray icon that shows the number ---------------------------------------------------

const SIZE: u32 = 32;

/// 3×5 pixel glyphs (each row is 3 bits, left to right), drawn at 2× scale.
fn glyph(c: char) -> Option<(u32, [u8; 5])> {
    Some(match c {
        '0' => (3, [0b111, 0b101, 0b101, 0b101, 0b111]),
        '1' => (3, [0b010, 0b110, 0b010, 0b010, 0b111]),
        '2' => (3, [0b111, 0b001, 0b111, 0b100, 0b111]),
        '3' => (3, [0b111, 0b001, 0b111, 0b001, 0b111]),
        '4' => (3, [0b101, 0b101, 0b111, 0b001, 0b001]),
        '5' => (3, [0b111, 0b100, 0b111, 0b001, 0b111]),
        '6' => (3, [0b111, 0b100, 0b111, 0b101, 0b111]),
        '7' => (3, [0b111, 0b001, 0b001, 0b001, 0b001]),
        '8' => (3, [0b111, 0b101, 0b111, 0b101, 0b111]),
        '9' => (3, [0b111, 0b101, 0b111, 0b001, 0b111]),
        '.' => (1, [0b0, 0b0, 0b0, 0b0, 0b1]),
        'K' => (3, [0b101, 0b101, 0b110, 0b101, 0b101]),
        'M' => (3, [0b101, 0b111, 0b111, 0b101, 0b101]),
        'G' => (3, [0b111, 0b100, 0b101, 0b101, 0b111]),
        'B' => (3, [0b110, 0b101, 0b110, 0b101, 0b110]),
        _ => return None,
    })
}

fn text_width(text: &str, scale: u32) -> u32 {
    let glyphs: Vec<u32> = text.chars().filter_map(glyph).map(|(w, _)| w * scale).collect();
    glyphs.iter().sum::<u32>() + scale * glyphs.len().saturating_sub(1) as u32
}

fn draw_text(px: &mut [u8], text: &str, top: u32, scale: u32) {
    let mut x = SIZE.saturating_sub(text_width(text, scale)) / 2;
    for (w, rows) in text.chars().filter_map(glyph) {
        for (row, bits) in rows.iter().enumerate() {
            for col in 0..w {
                if bits >> (w - 1 - col) & 1 == 1 {
                    for dy in 0..scale {
                        for dx in 0..scale {
                            set(px, x + col * scale + dx, top + row as u32 * scale + dy);
                        }
                    }
                }
            }
        }
        x += (w + 1) * scale;
    }
}

fn set(px: &mut [u8], x: u32, y: u32) {
    if x < SIZE && y < SIZE {
        let i = ((y * SIZE + x) * 4) as usize;
        px[i..i + 4].copy_from_slice(&[255, 255, 255, 255]);
    }
}

/// A 32×32 RGBA icon: download speed on top, unit underneath, white on a soft dark
/// outline so it reads on both light and dark taskbars.
pub fn speed_icon(down_bytes_per_sec: f64) -> (Vec<u8>, u32) {
    let (value, unit) = split(down_bytes_per_sec);
    let mut px = vec![0u8; (SIZE * SIZE * 4) as usize];
    // Shrink long numbers ("123" fits at 2×; "1.2" too) so nothing gets cut off.
    let scale = if text_width(&value, 2) <= SIZE { 2 } else { 1 };
    draw_text(&mut px, &value, if scale == 2 { 3 } else { 6 }, scale);
    draw_text(&mut px, unit, 19, 2);

    // Outline: any transparent pixel next to a white one becomes translucent dark.
    let snapshot = px.clone();
    for y in 0..SIZE {
        for x in 0..SIZE {
            let i = ((y * SIZE + x) * 4) as usize;
            if snapshot[i + 3] != 0 {
                continue;
            }
            let near = (-1i32..=1).any(|dy| {
                (-1i32..=1).any(|dx| {
                    let (nx, ny) = (x as i32 + dx, y as i32 + dy);
                    nx >= 0 && ny >= 0 && (nx as u32) < SIZE && (ny as u32) < SIZE
                        && snapshot[((ny as u32 * SIZE + nx as u32) * 4 + 3) as usize] == 255
                })
            });
            if near {
                px[i..i + 4].copy_from_slice(&[20, 22, 26, 170]);
            }
        }
    }
    (px, SIZE)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_rates() {
        assert_eq!(format_rate(0.0), "0 B/s");
        assert_eq!(format_rate(512.0), "512 B/s");
        assert_eq!(format_rate(1_234.0), "1.2 KB/s");
        assert_eq!(format_rate(45_600.0), "46 KB/s");
        assert_eq!(format_rate(999_600.0), "1.0 MB/s");
        assert_eq!(format_rate(2_500_000_000.0), "2.5 GB/s");
    }

    #[test]
    fn skips_virtual_adapters() {
        assert!(counted("Wi-Fi"));
        assert!(counted("Ethernet"));
        assert!(counted("en0"));
        assert!(counted("wlp2s0"));
        assert!(counted("Local Area Connection"));
        assert!(!counted("lo"));
        assert!(!counted("vEthernet (WSL)"));
        assert!(!counted("utun3"));
        assert!(!counted("docker0"));
    }

    #[test]
    fn icon_has_pixels_and_fits() {
        for v in [0.0, 9.9, 123.0, 1_200.0, 99_000_000.0] {
            let (px, size) = speed_icon(v);
            assert_eq!(px.len(), (size * size * 4) as usize);
            assert!(px.chunks(4).any(|p| p == [255, 255, 255, 255]));
        }
    }
}
