import {inspectCheckout,reviewMissingCheckout,reconcilePayment} from '../lib/unpaid-order.js';
import {answerRequest,checkCancellationRequests,openRequests} from '../lib/order-help.js';
import {tryCustomerEmails} from '../lib/customer-email.js';
import {ownerOrderPage} from '../lib/owner-order-page.js';
import {reviewCancellation,cancelAndRefund} from '../lib/order-cancellation.js';
import {dispatchQuietly} from '../lib/shipment-email.js';
import {owner,merchantWrites} from '../lib/shop.js';
import {zipSync,strToU8} from 'fflate';
import {db,respondError,noStore,validUuid,stripe} from '../lib/server.js';
import {readPrintFiles,requireOrderPrintFiles,downloadPrintFile} from '../lib/order-print-files.js';
import {printfulClient,issue} from '../lib/printful.js';
import {trackPrintfulAttempt} from '../lib/printful-errors.js';
import {previewPrintFiles,previewGarments,readPrintfulCosts,reviewPrintful,reviewPrintfulRetry,approvePrintful,approvePrintfulRetry,checkStripePayment,refreshPrintful,interruptedApproval} from '../lib/printful-orders.js';
export default async function handler(req,res){
  noStore(res);
  if(!['GET','POST'].includes(req.method))return res.status(405).end();
  try{
    const user=await owner(req);merchantWrites();const store=db();
    if(req.method==='POST'){
      const b=typeof req.body==='string'?JSON.parse(req.body):req.body;
      if(!validUuid(b?.order_id))throw Object.assign(new Error('Invalid order.'),{status:400});
      if(b.action==='inspect_payment'||b.action==='release_missing_checkout'){
        const row=await store.from('orders').select('*').eq('id',b.order_id).eq('payment_status','pending').eq('fulfillment_status','unfulfilled').maybeSingle();
        if(row.error||!row.data)throw issue('This order changed. Refresh the desk.',409);
        const payments=stripe(),order=row.data;
        const session=await inspectCheckout(store,payments,order);
        if(session)return res.status(200).json(await reconcilePayment(store,order,session));
        const result=await reviewMissingCheckout(store,payments,order,user.id,b.action==='release_missing_checkout'?b:null);
        return res.status(200).json(result);
      }
      if(b.action==='answer_request')return res.status(200).json(await answerRequest(store,user.id,b));
      if(['approve_printful','approve_printful_retry'].includes(b.action))await checkCancellationRequests(store,b.order_id);
      if(b.action==='review_cancellation')return res.status(200).json(await reviewCancellation(store,stripe(),b.order_id));
      if(b.action==='cancel_refund')return res.status(200).json(await cancelAndRefund(store,stripe(),printfulClient,b.order_id,user.id,b));
      if(b.action==='preview_print_files')return res.status(200).json(await previewPrintFiles(store,b.order_id));
      if(b.action==='preview_garments')return res.status(200).json(await previewGarments(store,printfulClient(),b.order_id));
      if(b.action==='review_printful')return res.status(200).json(await trackPrintfulAttempt(store,b.order_id,'review',
        ()=>reviewPrintful(store,printfulClient(),b.order_id,b.estimate_ticket)));
      if(b.action==='review_printful_retry')return res.status(200).json(await trackPrintfulAttempt(store,b.order_id,'review',
        ()=>reviewPrintfulRetry(store,printfulClient(),b.order_id)));
      if(b.action==='approve_printful'||b.action==='approve_printful_retry'){
        if(!validUuid(b.quote_id))throw issue('Review the current estimate first.',400);
        const approve=b.action==='approve_printful_retry'?approvePrintfulRetry:approvePrintful;
        const approved=await trackPrintfulAttempt(store,b.order_id,'approval',
          ()=>approve(store,printfulClient(),b.order_id,user.id,b.quote_id,order=>checkStripePayment(stripe(),order),Number.isSafeInteger(b.accepted_loss_minor)?b.accepted_loss_minor:null));
        await tryCustomerEmails(store,b.order_id);return res.status(200).json(approved);
      }
      if(b.action==='refresh_printful'){const refreshed=await refreshPrintful(store,printfulClient(),b.order_id,order=>checkStripePayment(stripe(),order));await Promise.all([dispatchQuietly(store,b.order_id),tryCustomerEmails(store,b.order_id)]);return res.status(200).json(refreshed);}
      if(b.action==='confirm_delivery'){
        if(!validUuid(b.shipment_id)||b.confirmed!==true||!(b.tracking==null||typeof b.tracking==='string'))throw issue('Verify this package was delivered first.',400);
        const result=await store.rpc('confirm_package_delivery',{p_order:b.order_id,p_shipment:b.shipment_id,
          p_provider_key:null,p_delivered_at:null,p_owner:user.id,p_tracking:b.tracking||null});
        if(result.error||!['package_confirmed','delivered'].includes(result.data))throw issue('Delivery could not be confirmed. Refresh the order and check its tracking, returns and payment status.',409);
        if(result.data==='delivered')await tryCustomerEmails(store,b.order_id);
        return res.status(200).json({state:result.data});
      }
      if(b.action==='retry_shipping_email')return res.status(200).json(await dispatchQuietly(store,b.order_id));
      if(b.action==='prepare_print_files'){
        const files=await requireOrderPrintFiles(store,b.order_id);
        return res.status(200).json({state:'ready',file_count:files.length});
      }
      if(!validUuid(b.request_key)||b.confirmed_handoff!==true)throw Object.assign(new Error('Confirm the actual shipment handoff first.'),{status:400});
      const result=await store.rpc('record_shipment',{p_order:b.order_id,p_carrier:b.carrier,p_tracking:b.tracking,p_key:b.request_key,p_delivered:false});
      if(result.error?.code==='NA409')throw issue('This shipment was already saved with different details. Refresh the order and check the tracking before continuing.',409);
      if(result.error)throw Object.assign(new Error('Shipment could not be recorded. Verify the paid order and tracking details.'),{status:400});
      const [email]=await Promise.all([dispatchQuietly(store,b.order_id),tryCustomerEmails(store,b.order_id)]);
      return res.status(200).json({shipment_id:result.data,email});
    }
    if(req.query.requests!=null)return res.status(200).json(await openRequests(store,req.query.requests));
    if(req.query.costs){
      if(!validUuid(req.query.costs))throw issue('Invalid order.',400);
      return res.status(200).json(await readPrintfulCosts(store,printfulClient(),req.query.costs));
    }
    if(req.query.errors){
      if(!validUuid(req.query.errors))throw issue('Invalid order.',400);
      const errors=await store.from('printful_order_errors').select('occurred_at,stage,http_status,code,request_id,detail')
        .eq('order_id',req.query.errors).order('occurred_at',{ascending:false}).order('id',{ascending:false}).limit(20);
      if(errors.error)throw errors.error;
      return res.status(200).json({errors:errors.data});
    }
    if(!req.query.order){
      const fields='id,order_number,payment_status,fulfillment_status,created_at,checkout_requested_at,stripe_session_id,shipments(id,carrier,tracking_number,tracking_url,shipped_at,delivered_at,returned_at),order_disputes(dispute_id,status,amount_minor,currency,evidence_due),order_cancellations(state,reason,refund_status),order_items(quantity,product_snapshot,occasion_name:personalization_snapshot->occasion->>name),order_print_jobs(state,attempts,updated_at),printful_submissions(state,provider_id,provider_status,approved_at,submitted_at,review_reason,lease_until)';
      // Support already-open versions of the desk that still send an order-number cursor.
      if(req.query.after){
        if(!/^[1-9]\d{0,15}$/.test(req.query.after))throw issue('Invalid order page.',400);
        const result=await store.from('orders').select(fields.replace('checkout_requested_at,stripe_session_id,','')).eq('payment_status','paid')
          .in('fulfillment_status',['unfulfilled','in_production','partially_shipped']).gt('order_number',req.query.after)
          .order('order_number').order('id',{referencedTable:'order_items'}).limit(51);
        if(result.error)throw result.error;
        return res.status(200).json({orders:result.data.slice(0,50),next:result.data.length>50?result.data[49].order_number:null,returns:[],notices:[]});
      }
      const page=await ownerOrderPage(store,req.query,fields,true);
      for(const row of page.orders){
        if(row.printful_submissions){
          row.printful_submissions.interrupted=interruptedApproval(row.printful_submissions);
          delete row.printful_submissions.lease_until;
        }
        row.interrupted_checkout=!!row.checkout_requested_at&&!row.stripe_session_id&&row.payment_status==='pending'&&row.fulfillment_status==='unfulfilled';
        delete row.stripe_session_id;delete row.checkout_requested_at;
      }
      const cancellations=await store.from('order_cancellations').select('order_id,state,reason,refund_status,orders(order_number)')
        .neq('state','complete').order('requested_at').limit(50);
      if(cancellations.error)throw cancellations.error;
      let returns=[],notices=[],disputes=[],ownerEmailReviews=[];
      if(page.pagination.page===1){
        const [packages,mail,disputeRows,ownerMail]=await Promise.all([
          store.from('shipments').select('id,carrier,tracking_number,returned_at,return_reason,orders(order_number)').not('returned_at','is',null).order('returned_at',{ascending:false}).limit(50),
          store.from('shipment_email_deliveries').select('order_id,shipment_id,state,orders(order_number)').in('state',['pending','sending','review']).order('next_attempt').limit(50),
          store.from('order_disputes').select('dispute_id,order_id,status,amount_minor,currency,evidence_due,orders(order_number,fulfillment_status)').not('status','in','(won,warning_closed,prevented,lost)').order('evidence_due',{nullsFirst:false}).limit(50),
          store.from('owner_order_emails').select('order_id,orders(order_number)').eq('state','review').order('next_attempt').limit(50)
        ]);
        if(packages.error)throw packages.error;if(mail.error)throw mail.error;
        if(disputeRows.error)throw disputeRows.error;
        if(ownerMail.error)throw ownerMail.error;ownerEmailReviews=ownerMail.data;
        returns=packages.data;notices=mail.data;disputes=disputeRows.data;
      }
      const requests=await openRequests(store);
      return res.status(200).json({...requests,returns,notices,disputes,ownerEmailReviews,cancellations:cancellations.data,...page,next:page.pagination.page<page.pagination.pages?page.orders.at(-1)?.order_number:null});
    }
    if(!validUuid(req.query.order))throw Object.assign(new Error('Invalid order.'),{status:400});
    const order=await store.from('orders').select('id,order_number,shipping_address,contact_email,payment_status,fulfillment_status').eq('id',req.query.order).eq('payment_status','paid').neq('fulfillment_status','cancelled').single();
    if(order.error)throw Object.assign(new Error('Paid order not found.'),{status:404});
    const job=await store.from('order_print_jobs').select('state,renderer_version,ready_at').eq('order_id',order.data.id).single();
    if(job.error||job.data.state!=='ready')throw Object.assign(new Error('Prepare this order’s print files first.'),{status:409});
    const items=await store.from('order_items').select('id,quantity,product_snapshot,personalization_snapshot').eq('order_id',order.data.id);
    if(items.error)throw items.error;
    const files=await readPrintFiles(store,order.data.id),pack={};
    if(files.length!==items.data.reduce((sum,i)=>sum+i.quantity*4,0))throw new Error('Incomplete print archive.');
    const paths=new Set();
    for(const file of files){
      if(paths.has(file.storage_path))continue;
      paths.add(file.storage_path);
      pack[file.storage_path.slice(order.data.id.length+1)]=await downloadPrintFile(store,file);
    }
    pack['manifest.json']=strToU8(JSON.stringify({order:order.data,items:items.data,print_job:job.data,files},null,2));
    pack['README.txt']=strToU8('Archived print files from the paid order. Each item shares one front; every physical shirt has its own back and QR. Use the PNG files for printing. Outlined SVG masters are included. Canvas: 3000 x 3600 pixels, 10 x 12 inches at 300 DPI, sRGB with transparent background. Preserve the opaque white QR panel and its quiet zone. Match each back file to its shirt_id in manifest.json. Confirm placement/scale against the selected garment and approve a physical sample before production. Delivery details and QR identifiers are confidential.');
    const zip=Buffer.from(zipSync(pack));
    if(zip.length>4400000)throw Object.assign(new Error('This print archive is too large to download in one request. Contact the store administrator.'),{status:413});
    res.setHeader('Content-Type','application/zip');
    res.setHeader('Content-Disposition','attachment; filename="notai-order-'+order.data.order_number+'.zip"');
    return res.status(200).send(zip);
  }catch(e){respondError(res,e);}
}
