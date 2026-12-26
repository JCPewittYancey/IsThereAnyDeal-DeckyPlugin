import { useSettings } from '../hooks/useSettings'
import {DropdownItem, PanelSection, PanelSectionRow, ToggleField} from 'decky-frontend-lib'
import { countries } from '../models/Country';
import {SiGithub} from "react-icons/si";
import PanelSocialButton from "./PanelSocialButton";
import DlcSalesSection from "./DlcSalesSection";
import { PRICE_DISPLAY_OPTIONS, PriceDisplay } from "../utils/formatDeal";

const DeckyMenuOption = () => {
  const {
    allowVouchersInPrices,
    saveVouchers,
    country,
    saveCountry,
    fontSize,
    saveFontSize,
    paddingBottom,
    savePaddingBottom,
    storefronts,
    toggleStorefront,
    storefrontKeys,
    includeDlc,
    saveIncludeDlc,
    priceDisplay,
    savePriceDisplay
  } = useSettings();

  const priceDisplayOptions = PRICE_DISPLAY_OPTIONS.map((option, index) => ({ data: index, label: option.label, value: option.value }))

  const countryOptions = countries.map((country, index) => ({
    data: index,
    label: country.name,
    value: country.alpha2
  } as const))

  const fontSizeOptions = [];
  for (let size = 8; size <= 24; size++) {
    fontSizeOptions.push({ data: size, label: `${size}px`, value: size });
  }
  const paddingOptions = [];
  for (let size = 0; size <= 24; size++) {
    paddingOptions.push({ data: size, label: `${size}px`, value: size });
  }

  return (
    <>
        <DlcSalesSection enabled={includeDlc} display={priceDisplay as PriceDisplay} />
        <PanelSection title="Settings">
          <PanelSectionRow>
            <DropdownItem 
              label="Country"
              description="Select a store country"
              rgOptions={countryOptions} 
              selectedOption={countryOptions.find(option => option.value === country)?.data} 
              onChange={(option) => {
                const val = countryOptions.find(countryOption => countryOption.data === option.data)?.value
                saveCountry(val || country)
              }}
            ></DropdownItem>
          </PanelSectionRow>
          <PanelSectionRow>
            <ToggleField 
              label="Allow vouchers in prices" 
              checked={allowVouchersInPrices}
              onChange={(checked) => saveVouchers(checked)}
            /></PanelSectionRow>
          <PanelSectionRow>
            <ToggleField
              label="Include DLC"
              description="Rotate up to 5 on-sale DLC through the price bar and list all of them here"
              checked={includeDlc}
              onChange={(checked) => saveIncludeDlc(checked)}
            /></PanelSectionRow>
        </PanelSection>
        <PanelSection title="Storefronts">
            <div style={{ fontSize: '12px' , margin: '8px 0' }}>
                Storefronts let you control which store keys are included in results. Enabling Steam includes Steam keys, enabling Epic includes Epic Games Store keys, etc.
            </div>
            {storefrontKeys.map((storefrontKey) => (
                <PanelSectionRow key={`sf-${storefrontKey}`}>
                    <ToggleField
                        label={storefrontKey}
                        checked={storefronts[storefrontKey]}
                        onChange={(checked) => toggleStorefront(storefrontKey, checked)}
                    />
                </PanelSectionRow>
            ))}
        </PanelSection>
        <PanelSection title='Customization'>
          <DropdownItem
            label="Price to show"
            description="Today's lowest price, the lowest price ever, or both"
            rgOptions={priceDisplayOptions}
            selectedOption={priceDisplayOptions.find(option => option.value === priceDisplay)?.data ?? 0}
            onChange={(option) => savePriceDisplay(priceDisplayOptions[option.data as number]?.value ?? "both")}
          ></DropdownItem>
          <DropdownItem 
            label="Font Size"
            rgOptions={fontSizeOptions} 
            selectedOption={fontSizeOptions.find(option => option.value === fontSize)?.data}
            onChange={(option) => saveFontSize(option.data)}
          ></DropdownItem>
          <DropdownItem 
            label="Padding Bottom"
            description="Change how far the text will be from the bottom of the screen"
            rgOptions={paddingOptions} 
            selectedOption={paddingOptions.find(option => option.value === paddingBottom)?.data}
            onChange={(option) => savePaddingBottom(option.data)}
          ></DropdownItem>
        </PanelSection>
        <PanelSection title={'Links'}>
            <PanelSocialButton
                icon={<SiGithub fill="#5865F2" />}
                url="https://github.com/JtdeGraaf/IsThereAnyDeal-DeckyPlugin"
            >
                Github
            </PanelSocialButton>
        </PanelSection>
    </>
  );
}

export default DeckyMenuOption