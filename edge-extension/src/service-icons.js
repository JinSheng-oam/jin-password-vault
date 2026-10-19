import React from 'react'

// 高保真原生矢量彩色品牌图标库，对齐 Windows 客户端设计
export function GmailIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <path d='M2 6.5C2 5.12 3.12 4 4.5 4H6L12 9.5L18 4H19.5C20.88 4 22 5.12 22 6.5V17.5C22 18.88 20.88 20 19.5 20H18V10.2L12 15.2L6 10.2V20H4.5C3.12 20 2 18.88 2 17.5V6.5Z' fill='#EA4335' />
      <path d='M22 6.5V17.5C22 18.88 20.88 20 19.5 20H18V9.5L22 6.5Z' fill='#4285F4' />
      <path d='M2 6.5V17.5C2 18.88 3.12 20 4.5 20H6V9.5L2 6.5Z' fill='#34A853' />
      <path d='M6 9.5V20H18V9.5L12 14.5L6 9.5Z' fill='#FBBC05' fillOpacity='0.1' />
      <path d='M18 4L12 9.5L6 4H4.5C3.76 4 3.1 4.33 2.65 4.85L12 12.8L21.35 4.85C20.9 4.33 20.24 4 19.5 4H18Z' fill='#EA4335' />
    </svg>
  )
}

export function OutlookIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <rect x='2' y='4' width='20' height='16' rx='3.5' fill='#0078D4' />
      <path d='M13 7.5L21.5 13.5V6C21.5 4.9 20.6 4 19.5 4H13V7.5Z' fill='#28A8EA' />
      <path d='M2.5 13.5L13 20V12.5L2.5 5.5V13.5Z' fill='#005A9E' />
      <circle cx='7.5' cy='11.5' r='4.5' fill='#106EBE' />
      <circle cx='7.5' cy='11.5' r='3' fill='#FFFFFF' />
      <circle cx='7.5' cy='11.5' r='1.8' fill='#0078D4' />
    </svg>
  )
}

export function QqMailIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <rect x='2' y='4' width='20' height='16' rx='3.5' fill='#FBB03B' />
      <path d='M2 7.5L12 14.5L22 7.5' stroke='#FFFFFF' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' />
      <circle cx='12' cy='13.5' r='2.2' fill='#231F20' />
      <ellipse cx='12' cy='14' rx='1.4' ry='0.8' fill='#F7931E' />
    </svg>
  )
}

export function NetEaseMailIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <rect x='2' y='4' width='20' height='16' rx='3.5' fill='#D83B01' />
      <path d='M5.5 16.5V7.5L12 13L18.5 7.5V16.5' stroke='#FFFFFF' strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round' />
    </svg>
  )
}

export function GitHubIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <path fillRule='evenodd' clipRule='evenodd' d='M12 2C6.477 2 2 6.484 2 12.017C2 16.446 4.865 20.201 8.84 21.528C9.34 21.618 9.52 21.31 9.52 21.045C9.52 20.806 9.51 20.024 9.51 19.18C7 19.643 6.35 18.423 6.15 17.859C6.04 17.575 5.55 16.685 5.12 16.447C4.77 16.253 4.26 15.787 5.11 15.774C5.9 15.761 6.47 16.5 6.66 16.804C7.56 18.337 9.02 17.904 9.59 17.643C9.68 16.988 9.94 16.549 10.23 16.29C8.01 16.043 5.68 15.176 5.68 11.332C5.68 10.232 6.07 9.327 6.71 8.618C6.61 8.363 6.26 7.327 6.81 5.945C6.81 5.945 7.65 5.673 9.55 6.968C10.35 6.745 11.2 6.634 12.05 6.634C12.9 6.634 13.75 6.745 14.55 6.968C16.45 5.66 17.29 5.945 17.29 5.945C17.84 7.327 17.49 8.363 17.39 8.618C18.03 9.327 18.42 10.22 18.42 11.332C18.42 15.19 16.08 16.043 13.86 16.29C14.22 16.602 14.54 17.211 14.54 18.157C14.54 19.518 14.53 20.618 14.53 20.954C14.53 21.22 14.71 21.538 15.22 21.436C19.18 20.108 22 16.381 22 12.017C22 6.484 17.522 2 12 2Z' fill='#24292E' />
    </svg>
  )
}

export function GitLabIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <path d='M22.65 14.37L19.88 5.86C19.74 5.43 19.16 5.43 19.02 5.86L16.79 12.72H7.21L4.98 5.86C4.84 5.43 4.26 5.43 4.12 5.86L1.35 14.37C1.22 14.77 1.36 15.21 1.7 15.46L12 22.95L22.3 15.46C22.64 15.21 22.78 14.77 22.65 14.37Z' fill='#E24329' />
      <path d='M12 22.95L16.79 12.72H7.21L12 22.95Z' fill='#E24329' />
      <path d='M12 22.95L7.21 12.72H1.7L12 22.95Z' fill='#FC6D26' />
      <path d='M12 22.95L16.79 12.72H22.3L12 22.95Z' fill='#FC6D26' />
      <path d='M1.7 15.46L1.35 14.37C1.22 14.77 1.36 15.21 1.7 15.46Z' fill='#FCA326' />
      <path d='M22.3 15.46L22.65 14.37C22.78 14.77 22.64 15.21 22.3 15.46Z' fill='#FCA326' />
    </svg>
  )
}

export function DockerIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <path d='M22.5 11.8C21.8 11.2 20.8 11.1 20 11.4C19.7 10.4 19 9.6 18.1 9.2L17.5 8.9L17.2 9.5C16.9 10.2 16.9 11 17.1 11.7C16.6 11.8 16.2 12 15.9 12.3C15.4 11.7 14.2 11.5 12.9 11.5H3.1C2.5 11.5 2 12 2 12.6C2 16.5 5 19.5 12.2 19.5C18.6 19.5 22.1 16 22.4 12.6C22.6 12.3 22.6 12 22.5 11.8Z' fill='#1D63ED' />
      <rect x='7.4' y='6' width='2' height='1.8' rx='0.3' fill='#1D63ED' />
      <rect x='9.8' y='6' width='2' height='1.8' rx='0.3' fill='#1D63ED' />
      <rect x='12.2' y='6' width='2' height='1.8' rx='0.3' fill='#1D63ED' />
      <rect x='5' y='8.3' width='2' height='1.8' rx='0.3' fill='#1D63ED' />
      <rect x='7.4' y='8.3' width='2' height='1.8' rx='0.3' fill='#1D63ED' />
      <rect x='9.8' y='8.3' width='2' height='1.8' rx='0.3' fill='#1D63ED' />
      <rect x='12.2' y='8.3' width='2' height='1.8' rx='0.3' fill='#1D63ED' />
      <rect x='14.6' y='8.3' width='2' height='1.8' rx='0.3' fill='#1D63ED' />
    </svg>
  )
}

export function TencentCloudIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <path d='M19.4 15.2C19.1 17.4 17.2 19 15 19H7C4.2 19 2 16.8 2 14C2 11.4 3.9 9.3 6.4 9.1C7.2 6.7 9.4 5 12 5C15.1 5 17.7 7.3 18.2 10.3C20.3 10.7 22 12.5 22 14.8C22 16.2 21.3 17.4 20.2 18.2' stroke='#0052D9' strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round' />
      <path d='M8.5 14.5L12 11L15.5 14.5' stroke='#0052D9' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' />
    </svg>
  )
}

export function AliyunIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <rect x='2' y='3' width='20' height='18' rx='4' fill='#FF6A00' />
      <path d='M7 8H6C5.45 8 5 8.45 5 9V15C5 15.55 5.45 16 6 16H7' stroke='#FFFFFF' strokeWidth='2' strokeLinecap='round' />
      <path d='M17 8H18C18.55 8 19 8.45 19 9V15C19 15.55 18.45 16 18 16H17' stroke='#FFFFFF' strokeWidth='2' strokeLinecap='round' />
      <path d='M9.5 12H14.5' stroke='#FFFFFF' strokeWidth='2' strokeLinecap='round' />
    </svg>
  )
}

export function SynologyIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <rect x='2' y='3' width='20' height='18' rx='4' fill='#1C7CD6' />
      <text x='12' y='15' fill='#FFFFFF' fontSize='8.5' fontWeight='900' fontFamily='system-ui, sans-serif' textAnchor='middle'>DS</text>
    </svg>
  )
}

export function ZSpaceIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <rect x='2' y='3' width='20' height='18' rx='4' fill='#0E78F9' />
      <path d='M7 8H17L8.5 16H17' stroke='#FFFFFF' strokeWidth='2.5' strokeLinecap='round' strokeLinejoin='round' />
    </svg>
  )
}

export function FnosIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <rect x='2' y='3' width='20' height='18' rx='4' fill='#2060EE' />
      <path d='M7.5 7.5H16.5V11H11.5V13.5H15.5V16.5H7.5V7.5Z' fill='#FFFFFF' />
    </svg>
  )
}

export function CmbBankIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <circle cx='12' cy='12' r='10' fill='#CB141D' />
      <path d='M12 6.5V17.5M7 12H17' stroke='#FFFFFF' strokeWidth='2.2' strokeLinecap='round' />
      <circle cx='12' cy='12' r='3.2' stroke='#FFFFFF' strokeWidth='1.8' />
    </svg>
  )
}

export function IcbcBankIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <circle cx='12' cy='12' r='10' fill='#C7000B' />
      <circle cx='12' cy='12' r='5.5' stroke='#FFFFFF' strokeWidth='1.8' />
      <rect x='9' y='9' width='6' height='6' fill='#FFFFFF' />
      <rect x='10.2' y='10.2' width='3.6' height='3.6' fill='#C7000B' />
    </svg>
  )
}

export function AlipayIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <rect x='2' y='2' width='20' height='20' rx='4.5' fill='#1677FF' />
      <path d='M6 8.2H18M12 5.5V8.2M7 11.5H17M12 11.5C11.5 14.5 9.5 16.8 6.5 18M10.8 14.2C13 16.5 16.2 17.5 18.5 17.5' stroke='#FFFFFF' strokeWidth='1.9' strokeLinecap='round' />
    </svg>
  )
}

export function WeChatPayIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <circle cx='12' cy='12' r='10' fill='#07C160' />
      <ellipse cx='10' cy='10.5' rx='5' ry='4.2' fill='#FFFFFF' />
      <circle cx='8.5' cy='10' r='0.8' fill='#07C160' />
      <circle cx='11.5' cy='10' r='0.8' fill='#07C160' />
      <ellipse cx='14.8' cy='14' rx='4' ry='3.3' fill='#FFFFFF' />
      <circle cx='13.6' cy='13.5' r='0.65' fill='#07C160' />
      <circle cx='16' cy='13.5' r='0.65' fill='#07C160' />
    </svg>
  )
}

export function JdIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <rect x='2' y='3' width='20' height='18' rx='4' fill='#E1251B' />
      <text x='12' y='15.5' fill='#FFFFFF' fontSize='9' fontWeight='900' fontFamily='system-ui, sans-serif' textAnchor='middle'>JD</text>
    </svg>
  )
}

export function TaobaoIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <rect x='2' y='3' width='20' height='18' rx='4' fill='#FF5000' />
      <path d='M7 8.5H17M12 8.5V17M8.5 12.5H15.5' stroke='#FFFFFF' strokeWidth='2.2' strokeLinecap='round' />
    </svg>
  )
}

export function PinduoduoIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <rect x='2' y='3' width='20' height='18' rx='4' fill='#E02E24' />
      <path d='M12 6.5C8 6.5 6 9.5 6 12C6 14.5 8 17.5 12 17.5C16 17.5 18 14.5 18 12C18 9.5 16 6.5 12 6.5Z' fill='#FFFFFF' fillOpacity='0.25' />
      <circle cx='12' cy='12' r='3.2' fill='#FFFFFF' />
    </svg>
  )
}

export function NeteaseMusicIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <circle cx='12' cy='12' r='10' fill='#C20C0C' />
      <circle cx='12' cy='12' r='4.2' stroke='#FFFFFF' strokeWidth='1.8' />
      <circle cx='12' cy='12' r='1.5' fill='#FFFFFF' />
    </svg>
  )
}

export function AppleIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <path d='M18.71 19.5C17.88 20.74 17 21.95 15.66 21.97C14.32 22 13.89 21.18 12.37 21.18C10.84 21.18 10.37 21.95 9.1 22C7.79 22.05 6.8 20.68 5.96 19.47C4.25 17 2.94 12.45 4.7 9.39C5.57 7.87 7.13 6.91 8.82 6.88C10.1 6.86 11.32 7.75 12.11 7.75C12.89 7.75 14.37 6.68 15.92 6.84C16.57 6.87 18.39 7.1 19.56 8.82C19.47 8.88 17.39 10.1 17.41 12.63C17.44 15.65 20.06 16.66 20.13 16.69C20.1 16.78 19.72 18.09 18.71 19.5ZM15.97 4.9C16.64 4.08 17.09 2.95 16.97 1.81C15.99 1.85 14.81 2.46 14.11 3.28C13.49 4 12.95 5.16 13.1 6.27C14.19 6.36 15.3 5.72 15.97 4.9Z' fill='#1D1D1F' />
    </svg>
  )
}

export function BaiduIcon ({ size = 20, className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <rect x='2' y='3' width='20' height='18' rx='4' fill='#2932E1' />
      <circle cx='8' cy='8.5' r='1.5' fill='#E10602' />
      <circle cx='16' cy='8.5' r='1.5' fill='#E10602' />
      <circle cx='10' cy='6' r='1.3' fill='#E10602' />
      <circle cx='14' cy='6' r='1.3' fill='#E10602' />
      <ellipse cx='12' cy='13.5' rx='4' ry='3.2' fill='#FFFFFF' />
    </svg>
  )
}

export function VaultBoxIcon ({ size = 18, color = 'currentColor', className = '' }) {
  return (
    <svg className={className} width={size} height={size} viewBox='0 0 24 24' fill='none'>
      <path d='M3 9L6 4H18L21 9V18C21 19.1 20.1 20 19 20H5C3.9 20 3 19.1 3 18V9Z' stroke={color} strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round' />
      <path d='M3 9H9L10.5 12H13.5L15 9H21' stroke={color} strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round' />
    </svg>
  )
}

// 智能匹配账号对应的服务图标
export function getServiceIcon (account) {
  const text = `${account?.title || ''} ${account?.link || ''}`.toLowerCase()
  if (/gmail|google/.test(text)) return GmailIcon
  if (/outlook|hotmail|live\.com|office/.test(text)) return OutlookIcon
  if (/qq\.com|qq邮箱/.test(text)) return QqMailIcon
  if (/163|126|网易邮箱|yeah\.net/.test(text)) return NetEaseMailIcon
  if (/github/.test(text)) return GitHubIcon
  if (/gitlab/.test(text)) return GitLabIcon
  if (/docker/.test(text)) return DockerIcon
  if (/tencent|腾讯云/.test(text)) return TencentCloudIcon
  if (/aliyun|阿里云/.test(text)) return AliyunIcon
  if (/群晖|synology/.test(text)) return SynologyIcon
  if (/极空间|zspace/.test(text)) return ZSpaceIcon
  if (/飞牛|fnos/.test(text)) return FnosIcon
  if (/招商银行|cmbchina|cmb/.test(text)) return CmbBankIcon
  if (/工商银行|icbc/.test(text)) return IcbcBankIcon
  if (/alipay|支付宝/.test(text)) return AlipayIcon
  if (/wechat|weixin|微信/.test(text)) return WeChatPayIcon
  if (/jd\.com|京东/.test(text)) return JdIcon
  if (/taobao|淘宝/.test(text)) return TaobaoIcon
  if (/pinduoduo|拼多多/.test(text)) return PinduoduoIcon
  if (/music\.163|网易云音乐/.test(text)) return NeteaseMusicIcon
  if (/apple|icloud/.test(text)) return AppleIcon
  if (/baidu|百度/.test(text)) return BaiduIcon
  return null
}

// 账号徽标渲染：优先彩色高保真矢量品牌图标，未匹配展示精致首字方印
export function AccountMark ({ account, large = false }) {
  const ServiceIcon = getServiceIcon(account)
  const size = large ? 44 : 22

  if (ServiceIcon) {
    return (
      <span className={'account-mark-box' + (large ? ' large' : '')} aria-hidden='true'>
        <ServiceIcon size={size} />
      </span>
    )
  }

  const initial = (account?.title || '?').trim().slice(0, 1).toUpperCase()
  return (
    <span className={'account-mark-seal' + (large ? ' large' : '')} aria-hidden='true'>
      {initial}
    </span>
  )
}
