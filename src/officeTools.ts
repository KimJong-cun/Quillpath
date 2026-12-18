export const officeLabels={
  excel_read:'读取 Excel 工作簿', excel_edit:'生成 Excel 待审工作簿',
  ppt_read:'用 PPT Master 读取幻灯片', ppt_create:'用 PPT Master 生成可编辑演示', ppt_edit:'用 PPT Master 生成待审演示修改',
} as const

export type OfficeTool=keyof typeof officeLabels
export type OfficeProposal={id:string,name:string,path:string,changes:string[]}
export type OfficeAccess={run(name:OfficeTool,args:Record<string,unknown>,signal:AbortSignal,owner?:string):Promise<unknown>}
export const isOfficeTool=(name:string):name is OfficeTool=>Object.hasOwn(officeLabels,name)
export const isOfficeWrite=(name:string)=>name==='excel_edit'||name==='ppt_create'||name==='ppt_edit'

const source={type:'string',description:'工作区相对路径。与 draft 二选一'}
const draft={type:'string',description:'本任务先前工具返回的 proposal.id。与 source 二选一'}
const delivery_folder={type:'string',description:'多份关联成果共用的任务子目录名，单份省略'}
const output={type:'string',description:'新的中文或英文文件名，带正确扩展名。用户保留后才保存到交付文档/，proposal.path 是保存位置'}
const range={type:'string',description:"A1 地址，例如 '实验数据'!A1:D10。写入必须指定工作表，现有工作簿可用读取工具确认工作表名"}
const overwrite={type:'boolean',description:'默认保护已有单元格，只有用户要求替换时才设为 true'}
export const officeFields={
  excel_read:{source,draft,range},
  excel_edit:{source,draft,output,delivery_folder,operations:{type:'array',minItems:1,maxItems:20,items:{type:'object',oneOf:[
    {properties:{tool:{type:'string',enum:['write_cells']},start_cell:range,values:{type:'array',items:{type:'array',items:{type:['string','number','boolean','null']}}},allow_overwrite:overwrite},required:['tool','start_cell','values'],additionalProperties:false},
    {properties:{tool:{type:'string',enum:['fill_formula']},range,formula:{type:'string',description:'以 = 开始的 Excel 公式，例如 =SUM(B2:B6)'},allow_overwrite:overwrite},required:['tool','range','formula'],additionalProperties:false},
  ]}}},
  ppt_read:{source,draft,page:{type:'integer',minimum:1,description:'可选，只读取此页。省略时返回首页及后续页摘要'}},
  ppt_create:{output,delivery_folder,slides:{type:'array',minItems:1,maxItems:25,items:{type:'string',description:'每个字符串是一页独立 SVG。根元素含 xmlns="http://www.w3.org/2000/svg"、width、height、viewBox 和 lang，统一画布。采用 text、tspan、g、rect、path、polygon 等原生图元。字体通过 font-family 属性指定。使用内联颜色属性和渐变，可编辑文字直接用 text，禁止样式表、脚本、外部资源和图片。'}}},
  ppt_edit:{source,draft,output,delivery_folder,replacements:{type:'array',minItems:1,maxItems:50,items:{type:'object',properties:{
    page:{type:'integer',minimum:1},before:{type:'string',description:'该页内可唯一定位的原文，须在同一文本片段内'},after:{type:'string',description:'替换文字，传入空字符串删除'},
  },required:['page','before','after'],additionalProperties:false}}},
}

export const officeRequired={excel_read:[],excel_edit:['output','operations'],ppt_read:[],ppt_create:['output','slides'],ppt_edit:['output','replacements']}
export const officeDescriptions={
  excel_read:'。读取 .xlsx 工作表概览或指定区域，结果包含公式及值。必须指定 source 或 draft。',
  excel_edit:'。支持从工作区 .xlsx 或待审稿修改副本。均省略则在空白 Sheet1 新建。使用公式计算汇总。待审工作簿可在同一任务传给 excel_read。',
  ppt_read:'。读取指定 .pptx 的幻灯片文字和页码。必须指定 source 或 draft。',
  ppt_create:'。用按页编排的 SVG 导出为具有原生文本和形状的 .pptx。先读需要引用的数据。将全部页面作为同一次调用提交。',
  ppt_edit:'。修改 .pptx 指定页面内的唯一文本片段并保留其余页面。先用 ppt_read 确认页码和原文。必须指定 source 或 draft。',
}
