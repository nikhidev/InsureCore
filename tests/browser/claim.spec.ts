import {test,expect,type Page} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
const pause=()=>process.env.CAPTURE_DEMO==='1'?new Promise(resolve=>setTimeout(resolve,1900)):Promise.resolve();

async function login(page:Page,id:string,label:string){
  const button=page.locator('.account');
  await button.click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('combobox',{name:'Account'}).selectOption(id);
  await dialog.getByRole('button',{name:/^(Sign in|Switch account)$/}).click();
  await expect(button).toContainText(label);
}

test('holder submits evidence, reviewer approves and finance settles',async({page})=>{
  const frame=page.getByRole('navigation',{name:'Workspace'});
  await mkdir('output/evidence',{recursive:true});
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Coverage you can keep track of.'})).toBeVisible();
  await pause();
  await login(page,'holder','Maya Rao');
  await expect(page.getByRole('heading',{name:'Welcome, Maya.'})).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Signed in');
  await page.screenshot({path:'output/evidence/overview.png',fullPage:true});
  await pause();
  await frame.getByRole('button',{name:'Policies'}).click();
  await page.getByRole('button',{name:'Start claim'}).click();
  const form=page.getByRole('dialog');
  await form.getByLabel('Claimed amount').fill('12000');
  await form.getByLabel('Description').fill('Fictional indoor water damage to insured property.');
  await pause();
  await form.getByRole('button',{name:'Save claim draft'}).click();
  await expect(page.getByRole('status')).toContainText('Draft saved');
  await page.getByLabel('Upload evidence').setInputFiles({name:'incident.txt',mimeType:'text/plain',buffer:Buffer.from('Synthetic incident report for review.')});
  await expect(page.getByRole('link',{name:'incident.txt'})).toBeVisible();
  await page.getByRole('button',{name:'Submit claim',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Submitted');
  await pause();
  await login(page,'claims','Riya Mehta');
  await frame.getByRole('button',{name:'Claims'}).click();
  await page.getByRole('button',{name:'View details'}).click();
  await page.getByRole('button',{name:'Assign to me'}).click();
  await page.getByLabel('Decision note').fill('Coverage and synthetic evidence verified.');
  await pause();
  await page.getByRole('button',{name:'Approve',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Approved');
  await pause();
  await login(page,'finance','Neel Patel');
  await frame.getByRole('button',{name:'Claims'}).click();
  await page.getByRole('button',{name:'View details'}).click();
  await page.getByRole('button',{name:'Record simulated settlement'}).click();
  await expect(page.getByRole('status')).toContainText('Settled');
  await expect(page.getByText('₹7,000',{exact:false})).toBeVisible();
  await page.screenshot({path:'output/evidence/settlement.png',fullPage:true});
  await pause();
});
