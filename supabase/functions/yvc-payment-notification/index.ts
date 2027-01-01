
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const respond = (body: object, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return respond({ error: "Unauthorized" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const emailFrom = Deno.env.get("EMAIL_FROM");

    if (!resendKey || !emailFrom) {
      return respond({ error: "Email secrets are missing" }, 500);
    }

    const db = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: authError } = await db.auth.getUser();

    if (authError || !user) {
      return respond({ error: "Invalid login" }, 401);
    }

    const { id, status } = await req.json();

    if (!id || !["Verified", "Rejected"].includes(status)) {
      return respond({ error: "Invalid registration or status" }, 400);
    }

    const { data: player, error } = await db
      .from("yvc_registrations")
      .select("id, full_name, email, payment_status")
      .eq("id", id)
      .single();

    if (error || !player) {
      return respond({ error: "Registration not found or admin access denied" }, 403);
    }

    if (player.payment_status !== status) {
      return respond({ error: "Registration status does not match" }, 409);
    }

    if (!player.email) {
      return respond({ error: "Player email is missing" }, 400);
    }

    const subject = status === "Verified"
      ? "YVC Ramadan PS Competition 2027 - Payment Verified"
      : "YVC Ramadan PS Competition 2027 - Registration Rejected";

    const message = status === "Verified"
      ? `Hello ${player.full_name}, your payment has been verified successfully. Your registration for the YVC Ramadan PS Competition 2027 is confirmed. Thank you!`
      : `Hello ${player.full_name}, unfortunately, your registration for the YVC Ramadan PS Competition 2027 has been rejected. Please contact YVC for assistance.`;

    const emailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: emailFrom,
        to: [player.email],
        subject,
        text: message,
      }),
    });

    const result = await emailResponse.json();

    if (!emailResponse.ok) {
      return respond({ error: "Email delivery failed", details: result }, 502);
    }

    return respond({ success: true, message: "Notification accepted", result });
  } catch (error) {
    return respond({ error: String(error) }, 500);
  }
});
