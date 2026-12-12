export type Permission = { view: 'none'|'own'|'all'; create: boolean; update: boolean; delete: boolean; payments: boolean; price: boolean; discount: boolean; export: boolean };
export type Package = {id: string;name: string;price: number;maxLocations: number|null;maxMembers: number|null;modules: string[]};
export type Access = {owner:boolean;themeColor?:string|null;superadmin?:boolean;businessStatus?:string;subscriptionRequired?:boolean;supportSession?:any;plan:Package;roleName:string;locationIds:number[]|null;permissions:Record<string,Permission>};
export const ACTIVE_MODULE_KEY='stockpro_active_module';
export const MODULE_DETAILS:Record<string,{label:string;description:string;home:string}>={
 pos:{label:'Point of sale',description:'Take sales and manage shifts.',home:'/pos'},
 inventory:{label:'Inventory',description:'Manage products, stock and transfers.',home:'/inventory'},
 sales:{label:'Sales',description:'Create invoices, quotations and sales documents.',home:'/sales'},
 customers:{label:'Customers',description:'Manage customers and CRM.',home:'/customers'},
 reports:{label:'Reports',description:'Review dashboards, reports and insights.',home:'/'},
 expenses:{label:'Expenses',description:'Record and review business expenses.',home:'/expenses'},
 purchases:{label:'Purchases',description:'Receive supplier purchases and orders.',home:'/purchases'},
 suppliers:{label:'Suppliers',description:'Manage supplier records.',home:'/suppliers'},
 discounts:{label:'Discounts',description:'Manage discount rules.',home:'/discounts'},
 loyalty:{label:'Loyalty',description:'Manage loyalty customers and rewards.',home:'/loyalty'},
 network:{label:'Business network',description:'Manage your BMNTRIX network.',home:'/network'},
 marketplace:{label:'Marketplace',description:'Publish and manage product listings.',home:'/marketplace'},
 accounting:{label:'Accounting',description:'Manage treasury and accounting.',home:'/accounting/dashboard'},
 users:{label:'Members',description:'Manage workspace members.',home:'/users'},
 roles:{label:'Roles',description:'Manage member access roles.',home:'/roles'},
 locations:{label:'Locations',description:'Manage business locations.',home:'/locations'},
 settings:{label:'Business settings',description:'Configure your business workspace.',home:'/business/settings'},
 payments:{label:'M-Pesa payments',description:'Review payment activity.',home:'/payments'},
 integrations:{label:'Integrations',description:'Manage API and integrations.',home:'/api-center'},
 supermarket:{label:'Supermarket operations',description:'Run supermarket operations.',home:'/supermarket'},
 fleet:{label:'Fleet management',description:'Manage fleet operations.',home:'/fleet'},
};
export function pageModule(path:string):string|null {
 if(path==='/kiosk')return 'pos';
 if(path==='/kiosk/stock'||path.startsWith('/kiosk/stock/'))return 'inventory';
 if(path.startsWith('/kiosk/'))return 'pos';
 if(path==='/'||/^\/(reports|insights|notifications|staff-performance)/.test(path))return 'reports';
 if(/^\/(accounts|account|accounting|treasury)(\/|$)/.test(path))return 'accounting';
 if(/^\/(inventory|setup|stock-transfers|stock-adjustments)(\/|$)/.test(path))return 'inventory';
 if(/^\/(sales|sales-ar)(\/|$)/.test(path))return 'sales';
 if(path.startsWith('/purchases')||path.startsWith('/orders'))return 'purchases';
 if(path.startsWith('/business/settings'))return 'settings';
 if(path==='/api-center'||path.startsWith('/api-center/'))return 'integrations';
 if(path.startsWith('/payments'))return 'payments';
 if(path.startsWith('/network'))return 'network';
 if(path.startsWith('/supermarket'))return 'supermarket';
 if(path.startsWith('/fleet'))return 'fleet';
 if(path==='/crm'||path.startsWith('/crm/'))return 'customers';
 return ['expenses','pos','customers','suppliers','locations','users','roles','discounts','loyalty'].find(key=>path===`/${key}`||path.startsWith(`/${key}/`))||null;
}
export function canVisit(access:Access|undefined,path:string){
 if(!access)return false;
 if((path==='/kiosk'||path.startsWith('/kiosk/'))&&access.plan.id!=='kiosk')return false;
 if(path.startsWith('/superadmin'))return !!access.superadmin;
 if(access.businessStatus==='suspended')return false;
 if(path.startsWith('/subscription/manage'))return !!access.superadmin;
 if(path.startsWith('/subscription'))return access.owner;
 if(access.subscriptionRequired)return false;
 if(path==='/')return true; // Home dashboard is visible to every signed-in member; its sections self-restrict by role
 const module=pageModule(path);if(!module)return true;
 if(['accounting','users','roles'].includes(module)&&!access.owner)return false;
 return access.plan.modules.includes(module)&&!!access.permissions[module]&&access.permissions[module].view!=='none';
}
export function availableModules(access:Access|undefined){
 if(!access)return [];
 return access.plan.modules.filter(key=>!!MODULE_DETAILS[key]&&!!access.permissions[key]&&access.permissions[key].view!=='none'&&!(key==='accounting'&&!access.owner)&&!(['users','roles'].includes(key)&&!access.owner));
}
export function moduleHome(module:string){return MODULE_DETAILS[module]?.home||'/';}
export function canAct(access:Access|undefined,module:string,action:keyof Permission){return !!access?.plan.modules.includes(module)&&!!access.permissions[module]?.[action]&&access.permissions[module][action]!=='none';}
