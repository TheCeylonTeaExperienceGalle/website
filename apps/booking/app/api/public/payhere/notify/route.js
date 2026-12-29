import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { applyNotification } from "@/lib/payhere-notification.mjs";

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    const form = await request.formData();
    const keys = [...form.keys()];
    if (new Set(keys).size !== keys.length) return NextResponse.json({ received: false }, { status: 400 });
    const status = await applyNotification(prisma, Object.fromEntries(form), {
      merchantId: process.env.PAYHERE_MERCHANT_ID,
      merchantSecret: process.env.PAYHERE_MERCHANT_SECRET,
    });
    return NextResponse.json({ received: status === 200 }, { status });
  } catch {
    console.error("PayHere notification could not be processed");
    return NextResponse.json({ received: false }, { status: 500 });
  }
}
