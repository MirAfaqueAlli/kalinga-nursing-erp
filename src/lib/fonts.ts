import localFont from "next/font/local";

/*
 * The font files are part of the project (src/fonts, open licence beside each), so neither
 * a build nor the running ERP needs Google. Latin letters, signs and ₹.
 */

/** The display font shared by the public website and the dashboard. */
export const jakarta = localFont({
  src: "../fonts/plus-jakarta-sans.woff2",
  variable: "--font-jakarta",
  weight: "200 800",
});

export const geistSans = localFont({
  src: "../fonts/geist.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
});

export const geistMono = localFont({
  src: "../fonts/geist-mono.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
});
