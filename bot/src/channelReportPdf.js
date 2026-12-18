/** Bounded local-only DPD table export. Callers provide already authorized saved facts. */
import { fileURLToPath, URL } from 'node:url';

const FONT=fileURLToPath(new URL('../assets/fonts/NotoSans-Regular.ttf',import.meta.url));
const BOLD=fileURLToPath(new URL('../assets/fonts/NotoSans-Bold.ttf',import.meta.url));
const LOGO=fileURLToPath(new URL('../assets/dpd-logo.svg',import.meta.url));
export const CHANNEL_REPORT_MAX_ROWS=5000;
const MAX_BYTES=8*1024*1024,MAX_PAGES=150;
const RED='#DC0032',INK='#262626',MUTED='#656565',LINE='#E2E2E2';
let logoPromise;
const logoImage=()=>logoPromise??=import('sharp').then(({default:sharp})=>sharp(LOGO).resize(600).png().toBuffer());
const invalid=()=>{throw new Error('Channel report data unavailable');};
function text(value,limit,{empty=true}={}) {
  if(typeof value!=='string'||value.length>limit||(!empty&&!value.trim())||/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value))invalid();
  return value;
}
function validate(input) {
  if(!input||typeof input!=='object')invalid();
  const title=text(input.title,120,{empty:false}),subtitle=text(input.subtitle??'',240),notice=text(input.notice??'',1000);
  if(typeof input.checkedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(input.checkedAt)
    ||!Number.isFinite(Date.parse(input.checkedAt))
    ||new Date(input.checkedAt).toISOString()!==input.checkedAt.replace(/(?:\.(\d{1,3}))?Z$/,(_,fraction)=>'.'+(fraction??'').padEnd(3,'0')+'Z'))invalid();
  if(!Array.isArray(input.summary)||input.summary.length>64||!Array.isArray(input.columns)||input.columns.length<1||input.columns.length>9
    ||!Array.isArray(input.rows)||input.rows.length>CHANNEL_REPORT_MAX_ROWS)invalid();
  const summary=input.summary.map(line=>text(line,1400));
  const seen=new Set();
  const columns=input.columns.map(column=>{
    if(!column||typeof column.key!=='string'||!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(column.key)||seen.has(column.key))invalid();
    seen.add(column.key);
    const width=column.width??1;
    if(typeof width!=='number'||!Number.isFinite(width)||width<0.25||width>10)invalid();
    return {key:column.key,label:text(column.label,80,{empty:false}),width};
  });
  const rows=input.rows.map(row=>{
    if(!row||typeof row!=='object'||Array.isArray(row))invalid();
    return Object.fromEntries(columns.map(column=>{
      const value=row[column.key];
      if(value===null||value===undefined)return [column.key,'none'];
      if(typeof value==='number'&&!Number.isFinite(value))invalid();
      if(!['string','number'].includes(typeof value))invalid();
      return [column.key,text(String(value),1000)];
    }));
  });
  const result={title,subtitle,notice,checkedAt:input.checkedAt,summary,columns,rows};
  if(Buffer.byteLength(JSON.stringify(result))>1200000)invalid();
  return result;
}

/** width is a relative column weight. No IO other than bundled local font/logo assets. */
export async function composeChannelReportPdf(input) {
  const data=validate(input);
  const [{default:PDFDocument},logo]=await Promise.all([import('pdfkit'),logoImage()]);
  const document=new PDFDocument({size:'A4',layout:data.columns.length>5?'landscape':'portrait',
    margins:{top:32,left:32,right:32,bottom:44},bufferPages:true,
    info:{Title:data.title,Author:'Depot Assistant',Creator:'DPD Assistance'}});
  document.registerFont('regular',FONT);document.registerFont('bold',BOLD);
  const chunks=[];let bytes=0;
  const finished=new Promise((resolve,reject)=>{
    document.on('data',chunk=>{bytes+=chunk.length;if(bytes>MAX_BYTES)document.destroy(new Error('Report too large'));else chunks.push(chunk);});
    document.on('end',()=>resolve(Buffer.concat(chunks)));
    document.on('error',()=>reject(new Error('Channel PDF generation unavailable')));
  });
  void finished.catch(()=>{});
  const left=32,width=document.page.width-64,bottom=document.page.height-52;
  let y=32,pages=1;
  document.on('pageAdded',()=>{if(++pages>MAX_PAGES)throw new Error('Report too long');});
  const weights=data.columns.reduce((sum,column)=>sum+column.width,0);
  const columns=data.columns.map(column=>({...column,width:width*column.width/weights}));
  if(columns.some(column=>column.width<32)){document.destroy();invalid();}
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Dublin',dateStyle:'short',timeStyle:'medium'}).format(new Date(data.checkedAt));
  function font(bold=false,size=9,color=INK){document.font(bold?'bold':'regular').fontSize(size).fillColor(color);}
  function paragraph(value,{bold=false,size=9,color=INK,gap=7}={}) {
    font(bold,size,color);
    const height=document.heightOfString(value,{width,lineGap:2});
    if(height>bottom-115)throw new Error('Report text too tall');
    if(y+height>bottom)newPage();
    document.text(value,left,y,{width,lineGap:2});y+=height+gap;
  }
  function heading() {
    document.rect(0,0,document.page.width,document.page.height).fill('#FFFFFF');
    document.image(logo,left,28,{width:55});
    font(true,16);const headingWidth=width-80;
    const height=document.heightOfString(data.title,{width:headingWidth,lineGap:2});
    document.text(data.title,left+80,31,{width:headingWidth,lineGap:2});
    y=Math.max(77,31+height+10);
    font(false,8,MUTED);document.text(`Snapshot: ${clock} · Europe/Dublin`,left,y,{width});y+=18;
    document.moveTo(left,y).lineTo(left+width,y).lineWidth(2).strokeColor(RED).stroke();y+=13;
  }
  function newPage(){document.addPage();heading();}
  function tableHeader() {
    font(true,8);
    const height=Math.max(...columns.map(column=>document.heightOfString(column.label,{width:column.width-12,lineGap:2})))+14;
    if(y+height>bottom)throw new Error('Report heading too tall');
    document.rect(left,y,width,height).fill(RED);let x=left;
    for(const column of columns){font(true,8,'#FFFFFF');document.text(column.label,x+6,y+6,{width:column.width-12,lineGap:2});x+=column.width;}
    y+=height;
  }
  try {
    heading();
    if(data.subtitle)paragraph(data.subtitle,{bold:true,size:11});
    for(const line of data.summary)paragraph(line);
    if(data.notice)paragraph(data.notice,{bold:true,color:RED,gap:12});
    paragraph('Saved snapshot — not live status.',{color:MUTED,size:8,gap:12});
    if(!data.rows.length)paragraph('No saved rows in this report.');
    else {
      if(y>bottom-80)newPage();
      tableHeader();
      for(const [index,row] of data.rows.entries()) {
        font();
        const height=Math.max(...columns.map(column=>document.heightOfString(row[column.key],{width:column.width-12,lineGap:2})))+14;
        if(height>bottom-155)throw new Error('Report row too tall');
        if(y+height>bottom){newPage();tableHeader();}
        if(y+height>bottom)throw new Error('Report row does not fit');
        if(index%2===0)document.rect(left,y,width,height).fill('#F5F5F5');
        let x=left;
        for(const column of columns){font();document.text(row[column.key],x+6,y+6,{width:column.width-12,lineGap:2});x+=column.width;}
        y+=height;document.moveTo(left,y).lineTo(left+width,y).lineWidth(0.4).strokeColor(LINE).stroke();
      }
    }
    const range=document.bufferedPageRange();
    for(let index=range.start;index<range.start+range.count;index++) {
      document.switchToPage(index);const footer=document.page.height-29;
      document.moveTo(left,footer-9).lineTo(left+width,footer-9).lineWidth(0.5).strokeColor(LINE).stroke();
      font(false,8,MUTED);const credit='Powered by Ivan Zamurenko',creditWidth=document.widthOfString(credit),creditX=(document.page.width-creditWidth)/2;
      document.text(credit,creditX,footer,{lineBreak:false});
      document.link(creditX,footer,creditWidth,12,'https://github.com/ivan-zamurenko');
      document.text(`${index+1} / ${range.count}`,left+width-36,footer,{lineBreak:false});
    }
    document.end();return await finished;
  } catch {
    document.destroy();throw new Error('Channel PDF generation unavailable');
  }
}
