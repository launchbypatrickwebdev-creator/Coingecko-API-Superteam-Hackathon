import { getTokenInfo } from "./discovery";
export async function getTokenSecurityInfo(mint:string){const {payload,endpoint}=await getTokenInfo(mint);const a=payload?.data?.attributes??{};return {endpoint,info:{gtScore:a.gt_score??a.geckoterminal_score??null,websites:a.websites??null,socials:a.socials??null,description:a.description??null,imageUrl:a.image_url??null}};}
