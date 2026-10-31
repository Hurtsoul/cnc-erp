/**
 * 一次性脚本：将 assets/1.png~assets/20.png（机台二维码的正确微信小程序码）上传到对象存储，
 * 并将返回的 key 写回 cnc_machines.weapp_qrcode_url。
 * 通过命令行参数指定机台范围，默认 1..20。
 * 用法：ts-node scripts/upload-qr-codes.ts 1 20
 */
import * as fs from 'fs';
import * as path from 'path';
import { S3Storage } from 'coze-coding-dev-sdk';
import { getSupabaseClient, loadEnv } from '../src/storage/database/supabase-client';

loadEnv();

const ASSET_DIR = path.resolve(__dirname, '../../assets');
const PREFIX = 'qrcodes/machine';

function getStorage(): S3Storage {
  return new S3Storage({
    endpointUrl: process.env.COZE_BUCKET_ENDPOINT_URL,
    accessKey: '',
    secretKey: '',
    bucketName: process.env.COZE_BUCKET_NAME,
    region: 'cn-beijing',
  });
}

async function main() {
  const from = Number(process.argv[2] ?? 1);
  const to = Number(process.argv[3] ?? from);
  const storage = getStorage();
  const client = getSupabaseClient();

  const results: Array<{ id: number; machine_no: string; key: string }> = [];

  for (let i = from; i <= to; i++) {
    const file = path.join(ASSET_DIR, `${i}.png`);
    if (!fs.existsSync(file)) {
      console.log(`[WARN] 缺少 assets/${i}.png，跳过`);
      continue;
    }
    const buffer = fs.readFileSync(file);
    const fileName = `${PREFIX}_${i}.png`;
    const key = await storage.uploadFile({
      fileContent: buffer,
      fileName,
      contentType: 'image/png',
    });
    console.log(`[OK] 机台图片 ${i}.png -> key=${key}`);

    // 查询机台（按 machine_no = CNC-xx 或 id）
    const { data: machine, error: qErr } = await client
      .from('cnc_machines')
      .select('id, machine_no')
      .or(`machine_no.eq.CNC-${String(i).padStart(2, '0')},id.eq.${i}`)
      .maybeSingle();
    if (qErr || !machine) {
      console.log(`[WARN] 未找到机台 CNC-${String(i).padStart(2, '0')}（或 id=${i}），跳过回填`);
      continue;
    }
    const { error: uErr } = await client
      .from('cnc_machines')
      .update({ weapp_qrcode_url: key })
      .eq('id', machine.id);
    if (uErr) {
      console.log(`[ERR] 回填机台 ${machine.machine_no} 失败: ${uErr.message}`);
      continue;
    }
    results.push({ id: machine.id, machine_no: machine.machine_no, key });
    console.log(`[OK] 机台 ${machine.machine_no} weapp_qrcode_url 已更新 -> ${key}`);
  }

  console.log('===================== 完成 =====================');
  for (const r of results) {
    console.log(`${JSON.stringify(r)}`);
  }
}

main().catch((e) => {
  console.error('脚本执行失败:', e);
  process.exit(1);
});