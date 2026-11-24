const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');

const supabaseUrl = process.env.COZE_SUPABASE_URL || 'https://br-savvy-wren-8f434a84.supabase2.aidap-global.cn-beijing.volces.com';
const supabaseKey = process.env.COZE_SUPABASE_ANON_KEY || '';

if (!supabaseKey) {
  console.error('Error: COZE_SUPABASE_ANON_KEY not set');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function main() {
  const tarPath = '/tmp/cnc-erp-update.tar.gz';
  const version = new Date().toISOString().replace(/[:.]/g, '').slice(0, 14);
  
  console.log('Uploading deployment package to erp-deploy bucket...');
  const fileContent = fs.readFileSync(tarPath);
  
  const { data, error } = await supabase.storage
    .from('erp-deploy')
    .upload('cnc-erp-update.tar.gz', fileContent, {
      contentType: 'application/gzip',
      upsert: true,
    });
  
  if (error) {
    console.error('Upload error:', error);
    process.exit(1);
  }
  console.log('Uploaded:', data);
  
  console.log('Uploading version file...');
  const { data: versionData, error: versionError } = await supabase.storage
    .from('erp-deploy')
    .upload('cnc-erp-version.txt', version, {
      contentType: 'text/plain',
      upsert: true,
    });
  
  if (versionError) {
    console.error('Version upload error:', versionError);
    process.exit(1);
  }
  console.log('Version uploaded:', versionData, 'version:', version);
  
  console.log('Done! Server will auto-update within 5 minutes.');
}

main().catch(console.error);
