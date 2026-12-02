import {z} from "zod";
import {evidenceSchema} from "./planning";
export const restaurantSuggestionSchema=z.object({name:z.string().trim().min(1).max(120),address:z.string().trim().min(1).max(300),specialty:z.string().min(1).max(500),rating:z.object({value:z.number().nonnegative(),scale:z.number().positive().max(100),platform:z.string().min(1).max(80)}).strict().refine(r=>r.value<=r.scale).nullable(),sourceIds:z.array(z.string()).min(1).max(5)}).strict();
export type RestaurantCard=z.infer<typeof restaurantSuggestionSchema>&{amapId:string|null;image:{url:string;attribution:string}|null;sources:z.infer<typeof evidenceSchema>[]};
export type RestaurantRecommendations={restaurants:RestaurantCard[];notice:string|null};

export const savedRestaurantsSchema=z.object({contextKey:z.string(),generatedAt:z.string(),formatVersion:z.number().optional(),restaurants:z.array(restaurantSuggestionSchema.extend({amapId:z.string().nullable(),image:z.object({url:z.string(),attribution:z.string()}).nullable(),sources:z.array(evidenceSchema)})).max(2),notice:z.string().nullable()});
export type SavedRestaurants=z.infer<typeof savedRestaurantsSchema>;
export function restaurantContextKey(requirements:import("./contracts").Requirements,day:import("./app").AppDay){return stableContext({requirements,day:{dayNumber:day.dayNumber,mealBreaks:day.mealBreaks,stops:day.stops.map(({name,startTime,durationMinutes,location})=>({name,startTime,durationMinutes,location}))}});}

export function restaurantIdentity(restaurant:RestaurantCard){return restaurant.amapId||"web:"+restaurant.name.normalize("NFKC").replace(/\s/g,"")+":"+restaurant.address;}
export function closedRestaurantName(name:string){return /暂停营业|停止营业|暂不营业|已歇业|已停业|永久关闭|已关闭/.test(name);}
export function reusableRestaurants(value:SavedRestaurants|undefined,contextKey:string):value is SavedRestaurants{return !!value&&sameRestaurantContext(value.contextKey,contextKey)&&!value.restaurants.some(r=>closedRestaurantName(r.name))&&((value.restaurants.length>0&&value.restaurants.every(r=>!!r.amapId))||value.formatVersion===6);}
export function restaurantMapUrl(restaurant:RestaurantCard){return restaurant.amapId?"https://www.amap.com/place/"+encodeURIComponent(restaurant.amapId):undefined;}

export function matchedRestaurantRecommendations(result:RestaurantRecommendations):RestaurantRecommendations{return {...result,restaurants:result.restaurants.filter(restaurant=>!!restaurant.amapId&&!closedRestaurantName(restaurant.name))};}

function stableContext(value:unknown):string{return JSON.stringify(value,(_key,item)=>item&&typeof item==="object"&&!Array.isArray(item)?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b))):item);}
export function sameRestaurantContext(left:string|undefined,right:string){if(left===right)return true;if(!left)return false;try{return stableContext(JSON.parse(left))===stableContext(JSON.parse(right));}catch{return false;}}
