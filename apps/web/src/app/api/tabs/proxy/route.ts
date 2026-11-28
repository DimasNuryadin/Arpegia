import { NextRequest, NextResponse } from "next/server";

/**
 * GET /api/tabs/proxy?url=...
 * Proxies online tab downloads (Guitar Pro files, MusicXML, ASCII tabs)
 * to avoid client-side browser CORS restrictions.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const targetUrl = searchParams.get("url");

    if (!targetUrl || !targetUrl.startsWith("http")) {
      return NextResponse.json(
        { success: false, error: "Invalid URL provided. Must start with http or https." },
        { status: 400 }
      );
    }

    const response = await fetch(targetUrl, {
      headers: {
        "User-Agent": "Arpegia-Tab-Reader/1.0",
      },
    });

    if (!response.ok) {
      return NextResponse.json(
        { success: false, error: `Upstream error HTTP ${response.status}: ${response.statusText}` },
        { status: response.status }
      );
    }

    const contentType = response.headers.get("content-type") || "application/octet-stream";
    const arrayBuffer = await response.arrayBuffer();

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to fetch tab from URL",
      },
      { status: 500 }
    );
  }
}
