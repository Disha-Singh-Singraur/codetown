import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "CodeTown — Your code, rebuilt as a 3D town";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(180deg, #0ea5e9 0%, #7dd3fc 58%, #4fb03f 58%, #3c8f2f 100%)",
          fontFamily: "system-ui, sans-serif",
          padding: "48px",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            background: "rgba(15, 23, 42, 0.84)",
            border: "2px solid rgba(255, 255, 255, 0.22)",
            borderRadius: "32px",
            padding: "44px 64px",
            boxShadow: "0 24px 60px rgba(0, 0, 0, 0.35)",
          }}
        >
          <div
            style={{
              fontSize: 72,
              fontWeight: 900,
              color: "#ffffff",
              letterSpacing: "-0.03em",
            }}
          >
            CodeTown
          </div>
          <div
            style={{
              marginTop: 14,
              fontSize: 28,
              fontWeight: 500,
              color: "#bae6fd",
              textAlign: "center",
            }}
          >
            Every folder a tower · Every file a house · AI-powered code explorer
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
