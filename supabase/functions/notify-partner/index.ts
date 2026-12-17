import nodemailer from "npm:nodemailer@6.9.10";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
};

interface MemberDirectory {
  "大大布": { email: string; partnerEmail: string; partnerName: string; selfName: string };
  "小小二": { email: string; partnerEmail: string; partnerName: string; selfName: string };
}

interface NotificationData {
  actor: string;
  partnerEmail: string;
  partnerName: string;
  type: "letter" | "memory" | "perspective";
  title: string;
  snippet?: string;
  date?: string;
  folder?: string;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  if (aBytes.length !== bBytes.length || aBytes.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

async function verifyWebhookAndResolveMembers(
  providedSecret: string
): Promise<{ valid: boolean; members?: MemberDirectory }> {
  const envSecret = Deno.env.get("WEBHOOK_SECRET") || "";
  const envBig = (Deno.env.get("MEMBER_BIG_EMAIL") || "").trim().toLowerCase();
  const envLittle = (Deno.env.get("MEMBER_LITTLE_EMAIL") || "").trim().toLowerCase();

  // 若环境变量已完整配置 WEBHOOK_SECRET 与双方邮箱，直接走常量时间内存校验
  if (envSecret && envBig && envLittle) {
    if (!timingSafeEqual(providedSecret, envSecret)) {
      return { valid: false };
    }
    return {
      valid: true,
      members: {
        "大大布": { email: envBig, partnerEmail: envLittle, partnerName: "小小二", selfName: "大大布" },
        "小小二": { email: envLittle, partnerEmail: envBig, partnerName: "大大布", selfName: "小小二" },
      },
    };
  }

  // 回退通过内置 SUPABASE_SERVICE_ROLE_KEY 调用非公开 RPC verify_notify_webhook
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceRoleKey || !providedSecret) {
    return { valid: false };
  }

  // 若配置了 envSecret，先确保请求头必须与之匹配
  if (envSecret && !timingSafeEqual(providedSecret, envSecret)) {
    return { valid: false };
  }

  const rpcRes = await fetch(`${supabaseUrl.replace(/\/+$/, "")}/rest/v1/rpc/verify_notify_webhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
    body: JSON.stringify({ p_secret: providedSecret }),
  });

  if (!rpcRes.ok) {
    console.error("verify_notify_webhook RPC failed with HTTP", rpcRes.status);
    return { valid: false };
  }

  const data = await rpcRes.json().catch(() => null);
  if (!data || (!envSecret && data.valid !== true)) {
    return { valid: false };
  }

  const bigEmail = envBig || String(data.big_email || "").trim().toLowerCase();
  const littleEmail = envLittle || String(data.little_email || "").trim().toLowerCase();
  if (!bigEmail || !littleEmail) {
    console.error("Member emails missing in both env and private_config.story_members");
    return { valid: false };
  }

  return {
    valid: true,
    members: {
      "大大布": { email: bigEmail, partnerEmail: littleEmail, partnerName: "小小二", selfName: "大大布" },
      "小小二": { email: littleEmail, partnerEmail: bigEmail, partnerName: "大大布", selfName: "小小二" },
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method Not Allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    // 1. 强制校验 Webhook 专属密钥，拒绝任何外部未授权伪造调用
    const webhookSecret = (req.headers.get("x-webhook-secret") || "").trim();
    const authResult = await verifyWebhookAndResolveMembers(webhookSecret);
    if (!authResult.valid || !authResult.members) {
      return new Response(JSON.stringify({ error: "Unauthorized webhook request" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const members = authResult.members;
    const smtpUser = (Deno.env.get("SMTP_USER") || members["大大布"].email).trim();
    const smtpPass = Deno.env.get("SMTP_PASS");
    const smtpHost = Deno.env.get("SMTP_HOST") || "smtp.qq.com";
    const smtpPort = Number(Deno.env.get("SMTP_PORT") || "465");
    const rawWebsiteUrl = Deno.env.get("WEBSITE_URL") || "https://edisonhuang22.github.io/our-story-2025/";
    const baseUrl = rawWebsiteUrl.endsWith("/") ? rawWebsiteUrl : `${rawWebsiteUrl}/`;

    if (!smtpPass) {
      console.error("Missing SMTP_PASS environment variable");
      return new Response(
        JSON.stringify({ error: "SMTP_PASS 未配置，请在 Supabase Secrets 中设置 QQ 邮箱授权码。" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const payload = await req.json().catch(() => ({}));
    let notifyData: NotificationData | null = null;

    // 2. 仅处理来自数据库触发器 / Database Webhook 的真实表变更事件（已移除未鉴权的 payload.action 手动分支）
    if (payload && payload.record && payload.table) {
      const { table, type, record, old_record } = payload;

      if (record.deleted_at) {
        return new Response(JSON.stringify({ message: "Ignored soft-deleted record" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // 信件创建
      if (table === "story_letters") {
        if (type !== "INSERT" || record.is_original) {
          return new Response(JSON.stringify({ message: "Ignored non-new or initial letter" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const member = members[record.sender as keyof MemberDirectory];
        if (!member) {
          return new Response(JSON.stringify({ message: "Unknown sender" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const unlockTs = record.unlock_at ? Date.parse(record.unlock_at) : NaN;
        const isLockedFuture = Number.isFinite(unlockTs) && unlockTs > Date.now();
        const unlockLabel = isLockedFuture
          ? new Date(unlockTs).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })
          : "";

        notifyData = {
          actor: member.selfName,
          partnerEmail: member.partnerEmail,
          partnerName: member.partnerName,
          type: "letter",
          title: String(record.title || "未命名信件"),
          snippet: isLockedFuture
            ? `⏳ 这是一封时光慢递信件，将在 ${unlockLabel} 为你开启，先留一点期待吧~`
            : record.body
              ? String(record.body).slice(0, 150)
              : "",
          date: String(record.date || ""),
        };
      }
      // 回忆创建
      else if (table === "story_gallery_entries") {
        if (type !== "INSERT" || record.hidden) {
          return new Response(JSON.stringify({ message: "Ignored hidden or non-insert gallery entry" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const member = members[record.author as keyof MemberDirectory];
        if (!member) {
          return new Response(JSON.stringify({ message: "Unknown author" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        notifyData = {
          actor: member.selfName,
          partnerEmail: member.partnerEmail,
          partnerName: member.partnerName,
          type: "memory",
          title: String(record.title || "新回忆"),
          snippet: record.body ? String(record.body).slice(0, 150) : "",
          date: String(record.memory_date || record.folder || ""),
          folder: String(record.folder || ""),
        };
      }
      // 心声/视角添加或修改
      else if (table === "memory_perspectives") {
        const bodyStr = String(record.body || "").trim();
        if (!bodyStr) {
          return new Response(JSON.stringify({ message: "Perspective body is empty" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        if (type === "UPDATE" && old_record && old_record.body === record.body) {
          return new Response(JSON.stringify({ message: "Perspective body unchanged" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const member = members[record.author as keyof MemberDirectory];
        if (!member) {
          return new Response(JSON.stringify({ message: "Unknown author" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        notifyData = {
          actor: member.selfName,
          partnerEmail: member.partnerEmail,
          partnerName: member.partnerName,
          type: "perspective",
          title: `${record.folder} 的回忆心声`,
          snippet: bodyStr.slice(0, 150),
          date: String(record.folder || ""),
          folder: String(record.folder || ""),
        };
      }
    }

    if (!notifyData) {
      return new Response(JSON.stringify({ message: "No notification required for this event." }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 3. 组装邮件文案与精准直达链接（全部经 HTML 实体转义防注入）
    let subject = "";
    let headerTitle = "";
    let typeBadge = "";
    let actionTip = "";
    let buttonLabel = "打开我们的小窝 ✨";
    let targetUrl = baseUrl;

    const cleanTitle = notifyData.title.replace(/[\r\n]+/g, " ").trim();

    if (notifyData.type === "letter") {
      subject = `💌【小窝信箱】${notifyData.actor} 给你写了一封新信件：《${cleanTitle}》`;
      headerTitle = `${notifyData.actor} 悄悄给你寄来了一封信`;
      typeBadge = "新 信 件";
      actionTip = "点击下方按钮即可直达我们的信箱拆阅~";
      buttonLabel = "直达信箱拆信 💌";
      targetUrl = `${baseUrl}easter-egg.html`;
    } else if (notifyData.type === "memory") {
      subject = `✨【新的回忆】${notifyData.actor} 添加了一段新记忆：《${cleanTitle}》`;
      headerTitle = `${notifyData.actor} 在小窝记录了一段新回忆`;
      typeBadge = "新 回 忆";
      actionTip = "点击直达这段回忆重温属于你们的美好瞬间~";
      buttonLabel = "查看这段回忆 ✨";
      if (notifyData.folder) {
        targetUrl = `${baseUrl}?memory=${encodeURIComponent(notifyData.folder)}#photos`;
      }
    } else {
      subject = `💭【回忆心声】${notifyData.actor} 写下了新的独家心声`;
      headerTitle = `${notifyData.actor} 在回忆中写下了专属心声`;
      typeBadge = "心 声 更 新";
      actionTip = "去看看对方此时此刻的心情与思绪吧~";
      buttonLabel = "查看专属心声 💭";
      if (notifyData.folder) {
        targetUrl = `${baseUrl}?memory=${encodeURIComponent(notifyData.folder)}#photos`;
      }
    }

    const safeSubject = escapeHtml(subject);
    const safeBadge = escapeHtml(typeBadge);
    const safeHeader = escapeHtml(headerTitle);
    const safePartner = escapeHtml(notifyData.partnerName);
    const safeTitle = escapeHtml(cleanTitle);
    const safeDate = notifyData.date ? escapeHtml(notifyData.date) : "";
    const rawSnippet = notifyData.snippet || "";
    const safeSnippet = rawSnippet
      ? escapeHtml(rawSnippet) + (rawSnippet.length >= 150 ? "..." : "")
      : "";
    const safeTip = escapeHtml(actionTip);
    const safeBtnLabel = escapeHtml(buttonLabel);
    const safeUrl = escapeHtml(targetUrl);

    const htmlContent = `
    <!DOCTYPE html>
    <html lang="zh-CN">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>${safeSubject}</title>
    </head>
    <body style="margin: 0; padding: 24px 12px; background-color: #faf7f4; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; color: #3d3532;">
      <div style="max-width: 520px; margin: 0 auto; background: #ffffff; border-radius: 20px; box-shadow: 0 10px 25px rgba(220, 180, 170, 0.18); overflow: hidden; border: 1px solid #f2e9e4;">
        <div style="background: linear-gradient(135deg, #f8b4be, #fcd5ce); padding: 28px 24px; text-align: center;">
          <div style="display: inline-block; background: rgba(255, 255, 255, 0.9); color: #d96b7d; padding: 4px 14px; border-radius: 12px; font-size: 12px; font-weight: bold; letter-spacing: 1px; margin-bottom: 12px;">
            ${safeBadge}
          </div>
          <h1 style="margin: 0; font-size: 20px; color: #4a383b; font-weight: 700; line-height: 1.4;">
            ${safeHeader}
          </h1>
        </div>

        <div style="padding: 26px 24px;">
          <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px 0; color: #5a4f4d;">
            亲爱的 <strong>${safePartner}</strong>：
          </p>
          <div style="background: #fdf9f7; border-left: 4px solid #f8b4be; padding: 16px 18px; border-radius: 8px; margin-bottom: 22px;">
            <div style="font-size: 16px; font-weight: bold; color: #2d2325; margin-bottom: 6px;">
              ${safeTitle}
            </div>
            ${safeDate ? `<div style="font-size: 13px; color: #9c8e8c; margin-bottom: 8px;">时间：${safeDate}</div>` : ""}
            ${safeSnippet ? `<div style="font-size: 14px; color: #6e605d; line-height: 1.6; white-space: pre-wrap;">${safeSnippet}</div>` : ""}
          </div>

          <p style="font-size: 14px; color: #8a7c79; line-height: 1.5; margin: 0 0 24px 0;">
            ${safeTip}
          </p>

          <div style="text-align: center; margin-bottom: 12px;">
            <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background: #e07a5f; color: #ffffff; text-decoration: none; padding: 12px 32px; border-radius: 25px; font-size: 15px; font-weight: bold; box-shadow: 0 4px 12px rgba(224, 122, 95, 0.35);">
              ${safeBtnLabel}
            </a>
          </div>
        </div>

        <div style="background: #faf4f0; padding: 14px 20px; text-align: center; font-size: 12px; color: #b0a4a2; border-top: 1px solid #f2e9e4;">
          大大布将军与小小二下士 · 专属秘密花园
        </div>
      </div>
    </body>
    </html>
    `;

    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    const info = await transporter.sendMail({
      from: `"小窝信使 (${notifyData.actor})" <${smtpUser}>`,
      to: notifyData.partnerEmail,
      subject: subject,
      html: htmlContent,
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: "通知邮件已成功发送",
        messageId: info.messageId,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Error sending notification:", message);
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
