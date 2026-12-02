const labels = {subtotal:'Shirts and printing', discount:'Printful discount', shipping:'Shipping', tax:'Tax',
  vat:'VAT', additional_fee:'Additional fee', fulfillment_fee:'Fulfillment fee', digitization:'Digitization',
  retail_delivery_fee:'Delivery fee'};

export function printfulCostRows(cost) {
  return Object.entries(cost.breakdown)
    .filter(([key, value]) => value || key === 'subtotal' || key === 'tax' || key === 'shipping')
    .map(([key, value]) => [labels[key] || key, key === 'discount' ? -value : value]);
}
