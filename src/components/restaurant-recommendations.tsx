"use client";
import {restaurantContextKey,sameRestaurantContext,matchedRestaurantRecommendations,restaurantIdentity,restaurantMapUrl} from "@/shared/restaurants";
import type {AppDay} from "@/shared/app";
import type {Requirements} from "@/shared/contracts";
export function RestaurantRecommendationsPanel({day,requirements}:{day:AppDay;requirements:Requirements}){
 const saved=day.restaurantRecommendations;
 if(!saved||!sameRestaurantContext(saved.contextKey,restaurantContextKey(requirements,day)))return null;
 const result=matchedRestaurantRecommendations(saved);
 if(!result.restaurants.length)return null;
  return <section className="restaurant-section" aria-labelledby="restaurants-heading"><div className="section-heading"><h3 id="restaurants-heading">当地美食推荐</h3></div>{result&&<><div className="restaurant-grid">{result.restaurants.map(restaurant=><article className="restaurant-card" key={restaurantIdentity(restaurant)}><a className="restaurant-card-link" href={restaurantMapUrl(restaurant)} target="_blank" rel="noreferrer" aria-label={`${restaurant.name}，在高德查看`}><div className="restaurant-photo">{restaurant.image?<img src={restaurant.image.url} alt={restaurant.name} loading="lazy" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.style.display="none";}}/>:null}<span className="restaurant-photo-placeholder">特色餐厅</span></div><div className="restaurant-card-body"><h4>{restaurant.name}</h4><p className="restaurant-address">{restaurant.address}</p>{restaurant.rating&&<p className="restaurant-rating">{restaurant.rating.value} 分</p>}<p>{restaurant.specialty}</p><span className="restaurant-detail-link">查看高德详情 ↗</span></div></a></article>)}</div>{result.notice&&<p role="status">{result.notice}</p>}</>}</section>;
}
