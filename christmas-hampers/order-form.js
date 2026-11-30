/* Front-end preparation only. See ORDER_CHECKOUT_HANDOFF.md before enabling payment. */
const prices = {'festive-joy':99,'scent-and-sweet':199,'grand-celebration':299};
const form = document.querySelector('#order-form');
const byId = id => document.getElementById(id);
const fields = {customerType:'Customer type',companyName:'Company',hamper:'Hamper',quantity:'Quantity',contactName:'Contact',contactEmail:'Email',contactPhone:'Contact phone',recipientName:'Recipient',recipientPhone:'Recipient phone',deliveryCompany:'Receiving venue',address:'Address',suburb:'Suburb',postcode:'Postcode',preferredDate:'Preferred receiving date',preferredTime:'Preferred receiving time',deliveryNotes:'Delivery notes',giftMessage:'Gift message',allergies:'Allergies / questions'};
function syncRecipient(){ if(byId('sameRecipient').checked){byId('recipientName').value=byId('contactName').value;byId('recipientPhone').value=byId('contactPhone').value;} }
function refresh(){
 const company = form.elements.customerType.value === 'company';
 byId('company-field').hidden=!company;byId('companyName').disabled=!company;byId('companyName').required=company;
 const wine=byId('hamper').value==='grand-celebration';byId('age-field').hidden=!wine;byId('ageConfirmed').required=wine;
 const qty=Number(byId('quantity').value),price=prices[byId('hamper').value];
 byId('subtotal').textContent=price&&Number.isInteger(qty)&&qty>0 ? 'Product subtotal: A$'+(price*qty).toFixed(2)+' — delivery to be confirmed' : '';
 syncRecipient();
}
form.addEventListener('input',refresh);form.addEventListener('change',refresh);
const selected=new URLSearchParams(location.search).get('hamper');if(prices[selected]) byId('hamper').value=selected;refresh();
form.addEventListener('submit',event=>{
 event.preventDefault();syncRecipient();if(!form.reportValidity())return;
 const data=Object.fromEntries(new FormData(form));const dl=byId('review-details');dl.replaceChildren();
 Object.entries(fields).forEach(([key,label])=>{if(!data[key])return;const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=key==='hamper'?byId('hamper').selectedOptions[0].textContent:data[key];dl.append(dt,dd);});
 form.hidden=true;byId('review').hidden=false;byId('review').focus();
});
byId('edit').addEventListener('click',()=>{byId('review').hidden=true;form.hidden=false;byId('hamper').focus();});
